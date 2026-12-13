// Compares the model's first-arrival times with every instrumental travel time NCEI lists for Sonami's historical
// events (scripts/sonami/ncei-observations.json, from fetch-ncei.mjs), and writes src/sonami/validation-ncei.json
// for the "How it works" dialog.
//
//   node scripts/sonami/validate-ncei.ts [event-id ...]
//
// Each gauge is read at the model's nearest ocean cell (within 80 km); gauges with none are skipped. Arrival in the
// model is the first time the surface there moves 1 cm. NCEI travel times are whole minutes from the earthquake.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { decodeDepth, stableTimeStep, nearestWetCell, latOfRow, lonOfCol, distanceKm, COLS } from '../../src/sonami/grid.ts';
import { initialSurface } from '../../src/sonami/okada.ts';
import { EVENTS } from '../../src/sonami/events.ts';
import { ReferenceSolver } from '../../src/sonami/reference-solver.ts';

interface Gauge { ncei: number; place: string; country: string; lat: number; lon: number; kind: 'tide-gauge' | 'deep-ocean'; travelMin: number }
const observations = JSON.parse(await readFile(new URL('./ncei-observations.json', import.meta.url), 'utf8')) as
  { source: string; fetched: string; events: Record<string, { nceiEventId: number; gauges: Gauge[] }> };
const OUT = new URL('../../src/sonami/validation-ncei.json', import.meta.url);
const HORIZON_H = 26;

const depth = decodeDepth(gunzipSync(await readFile(new URL('../../public/sonami/ocean-depth-0p25.u16.gz', import.meta.url))));
const dt = stableTimeStep(depth);
const wanted = process.argv.slice(2);
const previous = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => ({ events: {} }));
const results: Record<string, unknown> = { ...previous.events };

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

for (const [id, { nceiEventId, gauges }] of Object.entries(observations.events)) {
  if (wanted.length && !wanted.includes(id)) continue;
  const event = EVENTS.find(e => e.id === id)!;
  const located = gauges
    .filter(g => g.travelMin <= HORIZON_H * 60)
    .map(g => {
      const cell = nearestWetCell(depth, g.lat, g.lon);
      const offsetKm = cell < 0 ? -1 : distanceKm(g.lat, g.lon, latOfRow(Math.floor(cell / COLS)), lonOfCol(cell % COLS));
      return { ...g, cell, offsetKm };
    });
  const usable = located.filter(g => g.cell >= 0);
  const hours = Math.min(HORIZON_H, Math.max(...usable.map(g => g.travelMin)) / 60 + 1);
  const solver = new ReferenceSolver(depth, initialSurface(depth, event.segments), dt);
  const started = performance.now();
  for (let n = Math.ceil((hours * 3600) / dt); n > 0; n--) solver.step();
  const points = usable.map(g => {
    const arrival = solver.arrival[g.cell];
    return { ncei: g.ncei, place: g.place, kind: g.kind, observed: g.travelMin, model: arrival < 0 ? null : Math.round(arrival / 6) / 10, offsetKm: Math.round(g.offsetKm) };
  });
  const reached = points.filter(p => p.model != null) as (typeof points[number] & { model: number })[];
  const errors = reached.map(p => p.model - p.observed);
  const relative = reached.map(p => Math.abs(p.model - p.observed) / p.observed);
  const summary = {
    gauges: gauges.length, compared: reached.length, noOceanCell: located.length - usable.length, notReached: points.length - reached.length,
    beyondHorizon: gauges.length - located.length,
    medianErrorMin: Math.round(median(errors) * 10) / 10,
    medianAbsErrorMin: Math.round(median(errors.map(Math.abs)) * 10) / 10,
    within10pct: Math.round((relative.filter(r => r <= 0.1).length / reached.length) * 1000) / 1000,
  };
  results[id] = { nceiEventId, name: event.name, summary, points };
  console.log(`${event.name.en}: ${hours.toFixed(1)} h in ${((performance.now() - started) / 1000).toFixed(0)} s`, summary);
}

// Everything together, and the open-ocean gauges apart: they have no harbour between them and the model cell.
const all = Object.values(results as Record<string, { points: { kind: string; observed: number; model: number | null }[] }>).flatMap(e => e.points).filter(p => p.model != null) as { kind: string; observed: number; model: number }[];
const sum = (points: typeof all) => ({
  compared: points.length,
  medianErrorMin: Math.round(median(points.map(p => p.model - p.observed)) * 10) / 10,
  medianAbsErrorMin: Math.round(median(points.map(p => Math.abs(p.model - p.observed))) * 10) / 10,
  medianAbsErrorPct: Math.round(median(points.map(p => Math.abs(p.model - p.observed) / p.observed)) * 1000) / 10,
  within10pct: Math.round((points.filter(p => Math.abs(p.model - p.observed) <= 0.1 * p.observed).length / points.length) * 1000) / 1000,
});
const overall = { all: sum(all), tideGauges: sum(all.filter(p => p.kind === 'tide-gauge')), deepOcean: sum(all.filter(p => p.kind === 'deep-ocean')) };
console.log(overall);
await writeFile(OUT, JSON.stringify({ source: observations.source, fetched: observations.fetched, overall, events: results }));
