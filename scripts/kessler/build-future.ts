// Builds src/kessler/future-data.json, what the future model starts from:
//   node scripts/kessler/build-future.ts <cache dir with satcat.csv>
// - today's populations per shell, time-averaged from the drawn catalogue (public/kessler/catalog.bin.gz);
// - launches per year and shell, from SATCAT: payloads and rocket bodies launched in the last two years that are
//   still up, placed at their present mean altitude;
// - the breakup kernel: where the fragments of a collision in each shell end up, sampled with breakup.ts;
// - the decay of four real debris clouds, year by year, for validate-future.ts.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { decodeCatalog } from '../../src/kessler/catalog.ts';
import { occupancy, binOf } from '../../src/kessler/density.ts';
import { breakup } from '../../src/kessler/breakup.ts';
import { fromKeplerian, RE_KM } from '../../src/kessler/orbits.ts';
import { SHELLS, SHELL_KM, LOW_KM, shellOf, shellMid, type FutureData } from '../../src/kessler/future.ts';

const cache = process.argv[2];
if (!cache) throw new Error('usage: node scripts/kessler/build-future.ts <cache dir>');
const WINDOW_YEARS = 2;
const CLASS_EDGES = [-1.4, -1.0, -0.75]; // log10 A/m (m²/kg): the breakup model's quartiles above 10 cm
const CLASSES = CLASS_EDGES.length + 1;
const PLACE = Number(process.env.PLACE ?? 0.25); // where between perigee (0) and apogee (1) a fragment counts as being
const classOf = (logAm: number) => CLASS_EDGES.filter(e => logAm >= e).length;

// Today's populations.
const catalog = decodeCatalog(gunzipSync(await readFile('public/kessler/catalog.bin.gz')));
const toShells = (bins: Float64Array) => Array.from({ length: SHELLS }, (_, s) => {
  const lo = binOf(LOW_KM + s * SHELL_KM);
  let n = 0;
  for (let b = lo; b < lo + SHELL_KM / 10; b++) n += bins[b] ?? 0;
  return Math.round(n * 100) / 100;
});
const g = catalog.group;
const start = {
  active: toShells(occupancy(catalog.orbits, k => g[k] === 0 || g[k] === 1)),
  derelict: toShells(occupancy(catalog.orbits, k => g[k] === 2 || g[k] === 3)),
  debris: toShells(occupancy(catalog.orbits, k => g[k] === 4 || g[k] === 5)),
};
const startYear = 1970 + catalog.t0 / (365.25 * 86400e3);

// Launches over the last two years, from SATCAT.
const lines = (await readFile(join(cache, 'satcat.csv'), 'utf8')).trim().split(/\r?\n/);
const head = lines.shift()!.split(',');
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const satcat = lines.map(l => l.split(','));
const since = new Date(catalog.t0 - WINDOW_YEARS * 365.25 * 86400e3).toISOString().slice(0, 10);
const payloads = new Array(SHELLS).fill(0), rockets = new Array(SHELLS).fill(0);
let launchedPayloads = 0, payloadsInLeo = 0;
for (const r of satcat) {
  if (r[col.ORBIT_CENTER] !== 'EA' || !r[col.LAUNCH_DATE] || r[col.LAUNCH_DATE] < since) continue;
  const type = r[col.OBJECT_TYPE];
  if (type === 'PAY') launchedPayloads++;
  if (r[col.DECAY_DATE]) continue;
  const s = shellOf((+r[col.APOGEE] + +r[col.PERIGEE]) / 2);
  if (s < 0 || s >= SHELLS || +r[col.APOGEE] - +r[col.PERIGEE] > 400) continue;
  if (type === 'PAY') { payloads[s] += 1 / WINDOW_YEARS; payloadsInLeo++; }
  if (type === 'R/B') rockets[s] += 1 / WINDOW_YEARS;
}

// The breakup kernel: for each shell, many collisions' fragments, binned by the shell of their mean altitude and by
// their area-to-mass class. Fragments thrown below 180 km or above the top shell leave the model.
let seed = 20261213;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const SAMPLES = 6000;
const t = Date.UTC(2026, 0, 1);
const kernel: number[][] = [];
const classTotals = new Array(CLASSES).fill(0), classLogSum = new Array(CLASSES).fill(0);
for (let s = 0; s < SHELLS; s++) {
  const row = new Array(SHELLS * CLASSES).fill(0);
  let drawn = 0;
  while (drawn < SAMPLES) {
    const parent = fromKeplerian(t, RE_KM + shellMid(s), 0.0005, random() * Math.PI, random() * 2 * Math.PI, random() * 2 * Math.PI, random() * 2 * Math.PI);
    const { fragments, produced } = breakup(parent, t, 446, random);
    drawn += produced;
    for (const f of fragments) {
      // Drag acts mostly near perigee: a fragment sinks like a circular orbit a little above it.
      const perigee = (f.orbit.a * (1 - f.orbit.e) - 1) * RE_KM, apogee = (f.orbit.a * (1 + f.orbit.e) - 1) * RE_KM;
      const dst = shellOf(perigee + PLACE * (apogee - perigee));
      if (dst < 0 || dst >= SHELLS) continue;
      const c = classOf(Math.log10(f.areaToMass));
      row[dst * CLASSES + c] += 1;
      classTotals[c]++; classLogSum[c] += Math.log10(f.areaToMass);
    }
  }
  const sparse: number[] = [];
  row.forEach((n, k) => { const v = Math.round((n / drawn) * 1e5) / 1e5; if (v > 0) sparse.push(k, v); });
  kernel.push(sparse);
}
const all = classTotals.reduce((a, b) => a + b, 0);
const classB = classLogSum.map((sum, c) => Math.round(2.2 * 10 ** (sum / classTotals[c]) * 1e5) / 1e5);
const classShare = classTotals.map(n => Math.round((n / all) * 1e4) / 1e4);

const data: FutureData = {
  startYear: Math.round(startYear * 1000) / 1000,
  start,
  launches: { payloads: payloads.map(n => Math.round(n * 100) / 100), rockets: rockets.map(n => Math.round(n * 100) / 100), windowYears: WINDOW_YEARS },
  classB,
  kernel,
  classShare,
};
await writeFile('src/kessler/future-data.json', JSON.stringify(data));

// The decay of four debris clouds, for validation: of the pieces ever catalogued, how many are still up at each year's end.
const EVENTS = [
  { name: 'Fengyun-1C', date: '2007-01-11', altitudeKm: 865, match: /^FENGYUN 1C DEB/ },
  { name: 'Cosmos 2251', date: '2009-02-10', altitudeKm: 789, match: /^COSMOS 2251 DEB/ },
  { name: 'Iridium 33', date: '2009-02-10', altitudeKm: 789, match: /^IRIDIUM 33 DEB/ },
  { name: 'Cosmos 1408', date: '2021-11-15', altitudeKm: 480, match: /^COSMOS 1408 DEB/ },
];
const events = EVENTS.map(e => {
  const pieces = satcat.filter(r => e.match.test(r[col.OBJECT_NAME]));
  const end = new Date(catalog.t0).toISOString().slice(0, 10);
  const remaining: [number, number][] = [];
  for (let y = +e.date.slice(0, 4); ; y++) {
    const at = y === +end.slice(0, 4) ? end : `${y}-12-31`;
    remaining.push([y === +end.slice(0, 4) ? Math.round(startYear * 100) / 100 : y + 1, pieces.filter(r => !r[col.DECAY_DATE] || r[col.DECAY_DATE] > at).length / pieces.length]);
    if (at === end) break;
  }
  return { name: e.name, date: e.date, altitudeKm: e.altitudeKm, catalogued: pieces.length, remaining };
});
await writeFile('src/kessler/future-events.json', JSON.stringify(events, null, 1));

console.log('start year', data.startYear.toFixed(2), '| today: active', start.active.reduce((a, b) => a + b, 0).toFixed(0), 'derelict', start.derelict.reduce((a, b) => a + b, 0).toFixed(0), 'debris', start.debris.reduce((a, b) => a + b, 0).toFixed(0));
console.log('payloads launched in', WINDOW_YEARS, 'years:', launchedPayloads, '| still working in LEO:', payloadsInLeo, `(${(payloadsInLeo / WINDOW_YEARS).toFixed(0)} a year)`, '| rocket bodies left a year:', rockets.reduce((a, b) => a + b, 0).toFixed(0));
console.log('debris classes B (m²/kg):', classB.join(', '), '| share', classShare.join(', '));
console.log('kernel: share of fragments kept, shells 300/550/850/1200 km:', [300, 550, 850, 1200].map(h => kernel[shellOf(h)].filter((_, i) => i % 2).reduce((a, b) => a + b, 0).toFixed(2)).join(' / '));
for (const e of events) console.log(e.name, e.catalogued, e.remaining.map(([y, f]) => `${Math.floor(y)}:${f.toFixed(2)}`).join(' '));
