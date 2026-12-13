// Checks the future model against what has happened, and fits its one free parameter:
//   node scripts/kessler/validate-future.ts
// 1. Drag: each of four real debris clouds is put into the model in its year, as the breakup kernel spreads it, and
//    left to the air alone; the share still up each year is compared with SATCAT's record of the same pieces. The
//    strength of the solar cycle on air density is the value that fits the four best.
// 2. Collisions: the model's collision rate for today's sky is set beside the accidental collisions seen so far.
// 3. Breakups: the breakup model's count of pieces of 10 cm or more for each real event, beside what was catalogued.
// Writes src/kessler/validation-future.json.
import { readFile, writeFile } from 'node:fs/promises';
import { fragmentCount } from '../../src/kessler/breakup.ts';
import { shellOf, step, MOCAT, initialState, HITS, type FutureData, type Params } from '../../src/kessler/future.ts';

const data: FutureData = JSON.parse(await readFile('src/kessler/future-data.json', 'utf8'));
const events: { name: string; date: string; altitudeKm: number; catalogued: number; remaining: [number, number][] }[] =
  JSON.parse(await readFile('src/kessler/future-events.json', 'utf8'));
const classes = data.classB.length;
const yearOf = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); const y = d.getUTCFullYear(); return y + (d.getTime() - Date.UTC(y, 0, 1)) / (365.25 * 86400e3); };

function cloud(e: (typeof events)[number], p: Params) {
  const st = initialState(data);
  st.year = yearOf(e.date);
  st.active.fill(0); st.derelict.fill(0); st.debris.forEach(a => a.fill(0));
  const row = data.kernel[shellOf(e.altitudeKm)];
  for (let k = 0; k < row.length; k += 2) st.debris[row[k] % classes][Math.floor(row[k] / classes)] += row[k + 1];
  // SATCAT lists only pieces that lasted long enough to be catalogued, weeks to months after the event: compare shares
  // of what the model still has after that delay.
  const delay = Number(process.env.CATALOGUE_DELAY ?? 0.25);
  while (st.year < yearOf(e.date) + delay - 1e-6) step(st, data, null, p, 1 / 48);
  const catalogued = st.debris.reduce((sum, a) => sum + a.reduce((x, y) => x + y, 0), 0);
  const model: [number, number][] = [];
  for (const [year] of e.remaining) {
    while (st.year < year - 1e-6) step(st, data, null, p, Math.min(1 / 12, year - st.year));
    model.push([year, st.debris.reduce((sum, a) => sum + a.reduce((x, y) => x + y, 0), 0) / catalogued]);
  }
  const errors = model.map(([, f], k) => f - e.remaining[k][1]);
  return { model, rms: Math.sqrt(errors.reduce((s, x) => s + x * x, 0) / errors.length) };
}

let best = { solar: 0, rms: Infinity };
const scan: [number, number][] = [];
for (let solar = 0; solar <= 4.001; solar += 0.1) {
  const p = { ...MOCAT, solar };
  const rms = Math.sqrt(events.reduce((s, e) => s + cloud(e, p).rms ** 2, 0) / events.length);
  scan.push([Math.round(solar * 10) / 10, rms]);
  if (rms < best.rms) best = { solar: Math.round(solar * 10) / 10, rms };
}
const p = { ...MOCAT, solar: best.solar };
const clouds = events.map(e => {
  const { model, rms } = cloud(e, p);
  return { name: e.name, date: e.date, altitudeKm: e.altitudeKm, catalogued: e.catalogued, rms: Math.round(rms * 1000) / 1000,
    years: e.remaining.map(([y, f], k) => ({ year: Math.round(y * 100) / 100, observed: Math.round(f * 1000) / 1000, model: Math.round(model[k][1] * 1000) / 1000 })) };
});

// Collisions a year in today's sky, by kind, with MOCAT's avoidance.
const today = initialState(data);
const before = today.debris.map(a => a.slice());
const r = step(today, data, null, { ...p }, 1);
void before;

// Masses: Iridium 33 about 560 kg and Cosmos 2251 about 900 kg (NASA ODQN 13(2), 2009); Fengyun-1C 954 kg at launch
// (WMO OSCAR), without the interceptor, whose mass is not public; Cosmos 1408 1 750 kg at launch.
const MASSES: Record<string, number> = { 'Fengyun-1C': 954, 'Cosmos 1408': 1750, 'Iridium 33 + Cosmos 2251': 560 + 900 };
const catalogued = (name: string) => events.filter(e => name.includes(e.name)).reduce((s, e) => s + e.catalogued, 0);
const breakups = Object.entries(MASSES).map(([name, massKg]) => ({ name, massKg, model: Math.round(fragmentCount(massKg, 0.1)), catalogued: catalogued(name) }));

const out = { fittedSolar: best.solar, rms: Math.round(best.rms * 1000) / 1000, scan, clouds, collisionsPerYearToday: Math.round(r.collisions * 1000) / 1000, activeLostPerYearToday: Math.round(r.activeLost * 10) / 10, hits: HITS, breakups };
await writeFile('src/kessler/validation-future.json', JSON.stringify(out, null, 1));
console.log('fitted solar strength', best.solar, 'rms', best.rms.toFixed(3), '| rms at 0:', scan[0][1].toFixed(3));
for (const c of clouds) console.log(c.name.padEnd(12), 'rms', c.rms, c.years.map(y => `${Math.floor(y.year)} ${y.observed.toFixed(2)}/${y.model.toFixed(2)}`).join('  '));
console.log('today: collisions a year', r.collisions.toFixed(3), '| working satellites lost a year', r.activeLost.toFixed(1), '| hits', JSON.stringify(HITS));
for (const b of breakups) console.log(b.name.padEnd(26), 'model', b.model, 'catalogued', b.catalogued);
