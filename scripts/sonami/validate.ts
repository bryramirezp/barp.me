// Runs the CPU reference model on a historical event and prints arrival times and peak heights at coastal places.
//   node scripts/sonami/validate.ts <event-id> [hours]
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { decodeDepth, stableTimeStep, nearestWetCell } from '../../src/sonami/grid.ts';
import { initialSurface } from '../../src/sonami/okada.ts';
import { EVENTS } from '../../src/sonami/events.ts';
import { PLACES } from '../../src/sonami/places.ts';
import { ReferenceSolver } from '../../src/sonami/reference-solver.ts';

const [id = 'valdivia-1960', hoursArg = '24'] = process.argv.slice(2);
const event = EVENTS.find(e => e.id === id);
if (!event) throw new Error(`Unknown event ${id}; one of ${EVENTS.map(e => e.id).join(', ')}`);
const hours = Number(hoursArg);

const depth = decodeDepth(gunzipSync(await readFile(new URL('../../public/sonami/ocean-depth-0p25.u16.gz', import.meta.url))));
const dt = stableTimeStep(depth);
const eta0 = initialSurface(depth, event.segments);
let peak = 0, trough = 0;
for (const v of eta0) { peak = Math.max(peak, v); trough = Math.min(trough, v); }
console.log(`${event.name.en} Mw ${event.magnitude}: dt ${dt.toFixed(2)} s, initial surface ${trough.toFixed(2)} .. ${peak.toFixed(2)} m, slip ${event.segments.map(s => s.slipM.toFixed(1)).join(', ')} m`);

const solver = new ReferenceSolver(depth, eta0, dt);
const steps = Math.ceil(hours * 3600 / dt);
const started = performance.now();
for (let n = 0; n < steps; n++) {
  solver.step();
  if (n % 500 === 0) {
    let max = 0;
    for (const v of solver.eta) if (Math.abs(v) > max) max = Math.abs(v);
    if (!Number.isFinite(max) || max > 100) throw new Error(`Unstable at step ${n}: max |η| ${max}`);
  }
}
console.log(`${steps} steps in ${((performance.now() - started) / 1000).toFixed(1)} s`);

const hm = (s: number) => { if (s < 0) return '—'; const m = Math.round(s / 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const rows = PLACES.map(place => {
  const cell = nearestWetCell(depth, place.lat, place.lon);
  return { place: `${place.name} (${place.country})`, cell, arrival: cell < 0 ? -1 : solver.arrival[cell], max: cell < 0 ? 0 : solver.maxEta[cell] };
}).filter(r => r.cell >= 0).sort((a, b) => (a.arrival < 0 ? 1e9 : a.arrival) - (b.arrival < 0 ? 1e9 : b.arrival));
for (const r of rows) console.log(`${r.place.padEnd(26)} ${hm(r.arrival).padStart(13)}   ${r.max.toFixed(2)} m`);
const missing = PLACES.filter(p => nearestWetCell(depth, p.lat, p.lon) < 0).map(p => p.name);
if (missing.length) console.log(`No ocean cell within 80 km: ${missing.join(', ')}`);
