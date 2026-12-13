// How far the page's propagator (mean elements + J2 drift + Kepler, run on the GPU) drifts from SGP4, the model the
// orbits are published for. Uses the shipped catalogue for the page's side and the raw GP sets for SGP4.
//   node scripts/kessler/validate-propagator.ts <cache-dir-of-build-catalog>
// Writes src/kessler/validation-propagator.json.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { json2satrec, propagate } from 'satellite.js';
import { decodeCatalog } from '../../src/kessler/catalog.ts';
import { stateAt, RE_KM, perigeeKm, apogeeKm } from '../../src/kessler/orbits.ts';

const cache = process.argv[2];
if (!cache) throw new Error('Pass the cache directory used by build-catalog.mjs');
const catalog = decodeCatalog(gunzipSync(await readFile(new URL('../../public/kessler/catalog.bin.gz', import.meta.url))));
const raw = new Map<number, Record<string, unknown>>();
for (const name of ['active', 'debris', 'rockets', 'named', 'analyst']) for (const o of JSON.parse(await readFile(join(cache, `${name}.json`), 'utf8'))) raw.set(o.NORAD_CAT_ID, o);

const regime = (k: number) => {
  const o = catalog.orbits[k], hp = perigeeKm(o), ha = apogeeKm(o);
  if (ha < 2000) return 'LEO';
  if (hp > 35000 && ha < 37000) return 'GEO';
  if (o.e < 0.25) return 'MEO';
  return 'HEO';
};
// Every 7th object: about 4 700, spread through every group.
const sample = Array.from({ length: catalog.count }, (_, k) => k).filter(k => k % 7 === 0 && raw.has(catalog.norad[k]));
const OFFSETS_H = [0, 1, 6, 24, 72, 168];
const errors: Record<string, Record<number, number[]>> = {};
let failed = 0;
for (const k of sample) {
  const rec = json2satrec(raw.get(catalog.norad[k]) as never);
  const key = regime(k);
  errors[key] ??= Object.fromEntries(OFFSETS_H.map(h => [h, []]));
  for (const h of OFFSETS_H) {
    const ms = catalog.t0 + h * 3600e3;
    const truth = propagate(rec, new Date(ms));
    if (!truth || typeof truth.position !== 'object' || !truth.position) { failed++; continue; }
    const p = truth.position as { x: number; y: number; z: number };
    const mine = stateAt(catalog.orbits[k], ms).r.map(c => c * RE_KM);
    errors[key][h].push(Math.hypot(mine[0] - p.x, mine[1] - p.y, mine[2] - p.z));
  }
}

const quantile = (values: number[], q: number) => { const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const table = Object.fromEntries(Object.entries(errors).map(([key, byOffset]) => [key, {
  objects: byOffset[0].length,
  offsets: OFFSETS_H.map(h => ({ hours: h, medianKm: +quantile(byOffset[h], 0.5).toFixed(1), p90Km: +quantile(byOffset[h], 0.9).toFixed(1) })),
}]));
const result = { reference: new Date(catalog.t0).toISOString(), sampled: sample.length, sgp4Failures: failed, regimes: table };
await writeFile(new URL('../../src/kessler/validation-propagator.json', import.meta.url), `${JSON.stringify(result)}\n`);
for (const [key, row] of Object.entries(table)) console.log(key.padEnd(4), String(row.objects).padStart(5), row.offsets.map(o => `${o.hours}h ${o.medianKm}/${o.p90Km}`).join('  '));
