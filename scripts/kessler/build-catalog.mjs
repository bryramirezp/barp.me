// Builds the sky Kessler draws: every object with a public orbit in CelesTrak's GP data, classed with its SATCAT entry.
//   node scripts/kessler/build-catalog.mjs [cache-dir]
// Writes public/kessler/catalog.bin.gz (the orbits) and src/kessler/catalog-stats.json (counts, sources, date).
// CelesTrak asks for no more than one download of a set every two hours: pass a cache directory to reuse files.
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const cache = process.argv[2];
const BASE = 'https://celestrak.org/NORAD/elements/gp.php';
// "active" is every working satellite; the name queries pick up debris, rocket bodies and the dead payloads (nearly all
// object names have a space); "analyst" adds tracked objects not yet in the public catalogue.
const SETS = {
  active: `${BASE}?GROUP=active&FORMAT=json`,
  debris: `${BASE}?NAME=DEB&FORMAT=json`,
  rockets: `${BASE}?NAME=R/B&FORMAT=json`,
  named: `${BASE}?NAME=%20&FORMAT=json`,
  analyst: `${BASE}?GROUP=analyst&FORMAT=json`,
};
const SATCAT = 'https://celestrak.org/pub/satcat.csv';

async function get(name, url) {
  const file = cache && join(cache, name);
  if (file) {
    try { if (Date.now() - (await stat(file)).mtimeMs < 2 * 3600e3) return await readFile(file, 'utf8'); } catch {}
  }
  const response = await fetch(url, { headers: { 'User-Agent': 'barp.me Kessler build script' } });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const text = await response.text();
  if (file) { await mkdir(cache, { recursive: true }); await writeFile(file, text); }
  return text;
}

const GROUP = { working: 0, starlink: 1, dead: 2, rocket: 3, debris: 4, unknown: 5 };

const sets = {};
for (const [key, url] of Object.entries(SETS)) sets[key] = JSON.parse(await get(`${key}.json`, url));
const satcatLines = (await get('satcat.csv', SATCAT)).trim().split('\n');
const head = satcatLines[0].split(',');
const col = name => head.indexOf(name);
const satcat = new Map();
const onOrbit = { PAY: 0, 'R/B': 0, DEB: 0, UNK: 0 };
for (const line of satcatLines.slice(1)) {
  const f = line.split(',');
  const entry = { type: f[col('OBJECT_TYPE')], decayed: !!f[col('DECAY_DATE')], center: f[col('ORBIT_CENTER')] };
  satcat.set(Number(f[col('NORAD_CAT_ID')]), entry);
  if (!entry.decayed && entry.center === 'EA') onOrbit[entry.type] = (onOrbit[entry.type] ?? 0) + 1;
}

const active = new Set(sets.active.map(o => o.NORAD_CAT_ID));
const all = new Map();
for (const set of Object.values(sets)) for (const o of set) all.set(o.NORAD_CAT_ID, o);

const parseEpoch = s => Date.parse(s.endsWith('Z') ? s : `${s}Z`);
// The reference time is the download; deep-space sets can carry an epoch a few days ahead of it.
const fetchedMs = Math.floor(Date.now() / 60000) * 60000;
const STALE_DAYS = 30;
const objects = [];
let stale = 0, decayed = 0;
for (const o of all.values()) {
  const entry = satcat.get(o.NORAD_CAT_ID);
  if (entry?.decayed) { decayed++; continue; }
  const epochMs = parseEpoch(o.EPOCH);
  if (fetchedMs - epochMs > STALE_DAYS * 86400e3) { stale++; continue; }
  if (!(o.MEAN_MOTION > 0) || o.ECCENTRICITY >= 1) continue;
  let group;
  if (active.has(o.NORAD_CAT_ID)) group = /^STARLINK/.test(o.OBJECT_NAME) ? GROUP.starlink : GROUP.working;
  else if (entry?.type === 'PAY') group = GROUP.dead;
  else if (entry?.type === 'R/B') group = GROUP.rocket;
  else if (entry?.type === 'DEB') group = GROUP.debris;
  else group = GROUP.unknown;
  objects.push({ o, epochMs, group });
}
objects.sort((p, q) => p.group - q.group || p.o.NORAD_CAT_ID - q.o.NORAD_CAT_ID);

// Layout: count (u32), reserved (u32), reference time t0 (f64, ms), then eight f32 columns, the NORAD numbers (u32),
// the groups (u8) and the names (UTF-8, one per line).
const n = objects.length, t0 = fetchedMs;
const columns = [
  ({ o }) => o.MEAN_MOTION, ({ o }) => o.ECCENTRICITY, ({ o }) => o.INCLINATION, ({ o }) => o.RA_OF_ASC_NODE,
  ({ o }) => o.ARG_OF_PERICENTER, ({ o }) => o.MEAN_ANOMALY, ({ epochMs }) => (epochMs - t0) / 60000, ({ o }) => o.MEAN_MOTION_DOT,
];
const names = Buffer.from(objects.map(({ o }) => o.OBJECT_NAME.trim()).join('\n'), 'utf8');
const bytes = Buffer.alloc(16 + n * 4 * columns.length + n * 4 + n + names.length);
bytes.writeUInt32LE(n, 0);
bytes.writeDoubleLE(t0, 8);
let at = 16;
for (const value of columns) { for (const object of objects) { bytes.writeFloatLE(value(object), at); at += 4; } }
for (const { o } of objects) { bytes.writeUInt32LE(o.NORAD_CAT_ID, at); at += 4; }
for (const { group } of objects) bytes[at++] = group;
names.copy(bytes, at);

const out = new URL('../../public/kessler/', import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL('catalog.bin.gz', out), gzipSync(bytes, { level: 9 }));

const counts = Object.fromEntries(Object.entries(GROUP).map(([key, g]) => [key, objects.filter(x => x.group === g).length]));
const stats = {
  source: 'CelesTrak GP data and SATCAT (celestrak.org)',
  fetched: new Date(t0).toISOString(),
  drawn: n,
  counts,
  satcatOnOrbit: { ...onOrbit, total: Object.values(onOrbit).reduce((s, v) => s + v, 0) },
  skipped: { stale, decayed, staleDays: STALE_DAYS },
};
await writeFile(new URL('../../src/kessler/catalog-stats.json', import.meta.url), `${JSON.stringify(stats, null, 2)}\n`);
console.log(JSON.stringify(stats, null, 2));
console.log(`catalog.bin.gz: ${(gzipSync(bytes).length / 1024).toFixed(0)} KiB (${(bytes.length / 1024).toFixed(0)} KiB raw)`);
