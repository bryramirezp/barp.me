// Counts the real close approaches among the catalogue's objects below 2 050 km, by propagating every one with the
// page's model and screening every pair, and compares the count with the kinetic-gas estimate the page uses.
//   node scripts/kessler/count-conjunctions.ts [hours=6] [step-seconds=5]
// Writes src/kessler/validation-conjunctions.json.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { decodeCatalog, GROUPS } from '../../src/kessler/catalog.ts';
import { stateAt, RE_KM, perigeeKm } from '../../src/kessler/orbits.ts';
import { occupancy, shellVolume, encountersPerDay, BINS, binFloor, BIN_KM, binOf, MAX_KM } from '../../src/kessler/density.ts';

const [hoursArg = '6', stepArg = '5'] = process.argv.slice(2);
const HOURS = Number(hoursArg), STEP = Number(stepArg);
const catalog = decodeCatalog(gunzipSync(await readFile(new URL('../../public/kessler/catalog.bin.gz', import.meta.url))));
const low = Array.from({ length: catalog.count }, (_, k) => k).filter(k => perigeeKm(catalog.orbits[k]) < MAX_KM);
const n = low.length;
const SCREEN = 16 * STEP; // km: the furthest two objects closing at 16 km/s can be apart half a step from their closest approach, doubled
const THRESHOLDS = [1, 5];
// Objects flying together (docked to a station, a fresh batch from one launch, formation flyers) are not crossings:
// the kinetic-gas model counts encounters at crossing speed, so the count does too.
const MIN_SPEED = 0.5; // km/s

const px = new Float64Array(n), py = new Float64Array(n), pz = new Float64Array(n), vx = new Float64Array(n), vy = new Float64Array(n), vz = new Float64Array(n);
const state = { r: [0, 0, 0], v: [0, 0, 0] };
const encounters: { a: number; b: number; miss: number; speed: number; altitude: number }[] = [];
const started = performance.now();
const steps = Math.round((HOURS * 3600) / STEP);
for (let s = 0; s < steps; s++) {
  const ms = catalog.t0 + s * STEP * 1000;
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  for (let j = 0; j < n; j++) {
    stateAt(catalog.orbits[low[j]], ms, state);
    px[j] = state.r[0] * RE_KM; py[j] = state.r[1] * RE_KM; pz[j] = state.r[2] * RE_KM;
    vx[j] = state.v[0]; vy[j] = state.v[1]; vz[j] = state.v[2];
    const k = key(Math.floor(px[j] / SCREEN), Math.floor(py[j] / SCREEN), Math.floor(pz[j] / SCREEN));
    const list = cells.get(k);
    if (list) list.push(j); else cells.set(k, [j]);
  }
  for (let j = 0; j < n; j++) {
    const cx = Math.floor(px[j] / SCREEN), cy = Math.floor(py[j] / SCREEN), cz = Math.floor(pz[j] / SCREEN);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = cells.get(key(cx + dx, cy + dy, cz + dz));
      if (!list) continue;
      for (const m of list) {
        if (m <= j) continue;
        const rx = px[m] - px[j], ry = py[m] - py[j], rz = pz[m] - pz[j];
        if (rx * rx + ry * ry + rz * rz > SCREEN * SCREEN) continue;
        const ux = vx[m] - vx[j], uy = vy[m] - vy[j], uz = vz[m] - vz[j], u2 = ux * ux + uy * uy + uz * uz;
        if (u2 < MIN_SPEED * MIN_SPEED) continue;
        // Closest approach of the straight-line relative motion; counted at the step nearest to it.
        const tca = -(rx * ux + ry * uy + rz * uz) / u2;
        if (Math.abs(tca) > STEP / 2) continue;
        const miss = Math.hypot(rx + ux * tca, ry + uy * tca, rz + uz * tca);
        if (miss < THRESHOLDS[THRESHOLDS.length - 1]) encounters.push({ a: low[j], b: low[m], miss, speed: Math.sqrt(u2), altitude: Math.hypot(px[j], py[j], pz[j]) - RE_KM });
      }
    }
  }
  if (s % 720 === 0) console.log(`${((s * STEP) / 3600).toFixed(1)} h, ${encounters.length} encounters, ${((performance.now() - started) / 1000).toFixed(0)} s`);
}

// The kinetic-gas estimate for the same population, shell by shell.
const bins = occupancy(catalog.orbits, k => perigeeKm(catalog.orbits[k]) < MAX_KM);
const perDay = (d: number, v?: number) => { let sum = 0; for (let b = 0; b < BINS; b++) sum += encountersPerDay(bins[b], shellVolume(binFloor(b), binFloor(b) + BIN_KM), d, v); return sum; };
const days = HOURS / 24;
const median = (values: number[]) => { const s = [...values].sort((p, q) => p - q); return s[Math.floor(s.length / 2)] ?? 0; };
const pairKind = (e: { a: number; b: number }) => [GROUPS[catalog.group[e.a]], GROUPS[catalog.group[e.b]]].sort().join('–');
const result = {
  reference: new Date(catalog.t0).toISOString(),
  hours: HOURS, stepSeconds: STEP, objects: n, minSpeedKms: MIN_SPEED,
  thresholds: THRESHOLDS.map(d => {
    const found = encounters.filter(e => e.miss < d);
    const speed = median(found.map(e => e.speed));
    const kinds: Record<string, number> = {};
    for (const e of found) kinds[pairKind(e)] = (kinds[pairKind(e)] ?? 0) + 1;
    const byShell: Record<string, number> = {};
    for (const e of found) { const shell = `${binFloor(Math.floor(binOf(e.altitude) / 5) * 5)}`; byShell[shell] = (byShell[shell] ?? 0) + 1; }
    return {
      missKm: d, countedPerDay: +(found.length / days).toFixed(1), medianSpeedKms: +speed.toFixed(2),
      modelPerDay: +perDay(d).toFixed(1), modelPerDayAtMeasuredSpeed: +perDay(d, speed).toFixed(1),
      pairKinds: Object.fromEntries(Object.entries(kinds).sort((p, q) => q[1] - p[1]).map(([k, v]) => [k, +(v / days).toFixed(1)])),
      byShell50km: Object.fromEntries(Object.entries(byShell).sort((p, q) => q[1] - p[1]).slice(0, 12).map(([k, v]) => [k, +(v / days).toFixed(1)])),
    };
  }),
};
await writeFile(new URL('../../src/kessler/validation-conjunctions.json', import.meta.url), `${JSON.stringify(result, null, 1)}\n`);
console.log(JSON.stringify(result, null, 1));
