// The plate boundaries Sonami can rupture (public/sonami/faults.json, built by scripts/sonami/build-faults.mjs from
// PB2002 and Slab2), and the rupture that grows along one of them while the sea is held.
import { type FaultSegment, withMagnitude } from './okada.ts';

export type FaultKind = 'subduction' | 'convergent' | 'transform' | 'ridge';

export interface Fault {
  kind: FaultKind;
  plates: [number, string][]; // [first vertex, PB2002 pair] runs
  points: [number, number][]; // lon, lat
  megathrust?: [number, number, number, number][]; // per vertex: strike, dip, top depth km, 1 if from Slab2
  dextral?: boolean;
  along: number[]; // km from the first vertex (computed on load)
}

interface KindModel {
  magnitude: [number, number]; // what holding the sea sweeps through; the top is about the largest recorded
  length: (mw: number) => number; // km, rupture length scaling
  width: (mw: number, dip: number, top: number) => number; // km, down-dip, capped at the seismogenic depth
  dip: number;
  top: number;
  rake: (fault: Fault) => number;
}

// Rupture scaling: Blaser et al. (2010), Bull. Seismol. Soc. Am. 100, 2914-2926, by mechanism. Widths stop where
// the fault stops breaking: ~50 km deep on a megathrust, ~30 km on other thrusts, ~15 km on oceanic transforms and
// ridges. Largest recorded: Mw 9.5 Valdivia 1960 (subduction); ~8.5-8.7 Lisbon 1755 (Africa-Eurasia convergence);
// 8.1-8.2 Macquarie 1989 and 2004 (oceanic transform); ridges rarely exceed Mw 7.
const seismogenic = (maxDepth: number) => (w: number, dip: number, top: number) => Math.min(w, (maxDepth - top) / Math.sin(dip * Math.PI / 180));
export const KINDS: Record<FaultKind, KindModel> = {
  subduction: { magnitude: [7.5, 9.5], length: mw => 10 ** (-2.37 + 0.57 * mw), width: (mw, dip, top) => seismogenic(50)(10 ** (-1.86 + 0.46 * mw), dip, top), dip: 15, top: 5, rake: () => 90 },
  convergent: { magnitude: [7.0, 8.7], length: mw => 10 ** (-2.37 + 0.57 * mw), width: (mw, dip, top) => seismogenic(30)(10 ** (-1.86 + 0.46 * mw), dip, top), dip: 30, top: 3, rake: () => 90 },
  transform: { magnitude: [7.0, 8.2], length: mw => 10 ** (-2.69 + 0.64 * mw), width: (mw, dip, top) => seismogenic(15)(10 ** (-1.12 + 0.33 * mw), dip, top), dip: 89, top: 1, rake: f => (f.dextral ? 180 : 0) },
  ridge: { magnitude: [6.0, 7.0], length: mw => 10 ** (-1.91 + 0.52 * mw), width: (mw, dip, top) => seismogenic(15)(10 ** (-1.20 + 0.36 * mw), dip, top), dip: 45, top: 1, rake: () => -90 },
};

const RAD = Math.PI / 180;
const R_KM = 6371;
const SEGMENT_KM = 40; // the rupture is built from planes this long, each following the fault's local direction

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}
function azimuth(lat1: number, lon1: number, lat2: number, lon2: number) {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
/** Moves km along a bearing, on a sphere. */
function travel(lat: number, lon: number, bearing: number, km: number): [number, number] {
  const d = km / R_KM, b = bearing * RAD, p = lat * RAD;
  const lat2 = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b));
  const lon2 = lon * RAD + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(lat2));
  return [((lon2 / RAD + 540) % 360) - 180, lat2 / RAD];
}

export async function loadFaults(): Promise<Fault[]> {
  const response = await fetch('/sonami/faults.json');
  if (!response.ok) throw new Error('faults');
  const { faults } = (await response.json()) as { faults: Fault[] };
  for (const f of faults) {
    // Longitudes made continuous, so a line across the antimeridian (179.7°, -179.2°) does not wrap round the globe.
    for (let k = 1; k < f.points.length; k++) {
      const step = f.points[k][0] - f.points[k - 1][0];
      if (Math.abs(step) > 180) f.points[k][0] -= 360 * Math.round(step / 360);
    }
    f.along = [0];
    for (let k = 1; k < f.points.length; k++) {
      const [lon1, lat1] = f.points[k - 1], [lon2, lat2] = f.points[k];
      f.along.push(f.along[k - 1] + distanceKm(lat1, lon1, lat2, lon2));
    }
  }
  return faults;
}

export const faultLength = (f: Fault) => f.along[f.along.length - 1];

/** Point on a fault at a distance along it, with the fault's direction there and the vertex it lies after. */
function pointAt(f: Fault, s: number): { lon: number; lat: number; heading: number; k: number; t: number } {
  const along = Math.min(Math.max(s, 0), faultLength(f));
  let k = 0;
  while (k < f.points.length - 2 && f.along[k + 1] < along) k++;
  const [lon1, lat1] = f.points[k], [lon2, lat2] = f.points[k + 1];
  const span = f.along[k + 1] - f.along[k];
  const t = span > 0 ? (along - f.along[k]) / span : 0;
  const heading = azimuth(lat1, lon1, lat2, lon2);
  const [lon, lat] = travel(lat1, lon1, heading, t * span);
  return { lon, lat, heading, k, t };
}

export interface Snap { fault: Fault; along: number; km: number; lon: number; lat: number }

/** The fault point nearest to a place, if one lies within maxKm. */
export function nearestFault(faults: Fault[], lat: number, lon: number, maxKm: number): Snap | null {
  let best: Snap | null = null;
  const cos = Math.cos(lat * RAD);
  for (const f of faults) {
    for (let k = 0; k < f.points.length - 1; k++) {
      // Nearest point on the step in a local flat frame around the place, then the true distance there.
      let [ax, ay] = f.points[k], [bx, by] = f.points[k + 1];
      ax = (((ax - lon + 540) % 360) - 180) * cos; bx = (((bx - lon + 540) % 360) - 180) * cos; ay -= lat; by -= lat;
      if (Math.min(Math.abs(ax), Math.abs(bx)) * 111 > maxKm + 200 && Math.sign(ax) === Math.sign(bx)) continue;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
      const km = Math.hypot(ax + t * dx, ay + t * dy) * 111.2;
      if (km <= maxKm && (!best || km < best.km)) {
        const along = f.along[k] + t * (f.along[k + 1] - f.along[k]);
        const p = pointAt(f, along);
        best = { fault: f, along, km, lon: p.lon, lat: p.lat };
      }
    }
  }
  return best;
}

/** PB2002 pair at a distance along the fault. */
export function platesAt(f: Fault, along: number): string {
  const k = pointAt(f, along).k;
  let code = f.plates[0][1];
  for (const [start, pair] of f.plates) if (start <= k) code = pair;
  return code;
}

/** The magnitudes a fault can hold: its kind's range, topped where the rupture would outgrow the fault. */
export function magnitudeRange(f: Fault): [number, number] {
  const kind = KINDS[f.kind], [low, high] = kind.magnitude;
  let top = high;
  while (top > low && kind.length(top) > faultLength(f) * 1.05) top = Math.round((top - 0.1) * 10) / 10;
  return [low, top];
}

export interface Rupture { from: number; to: number; trace: [number, number][]; segments: FaultSegment[]; mw: number }

/** A rupture of magnitude mw centred on a point of the fault, as planes that follow the fault's bends. */
export function rupture(f: Fault, centre: number, mw: number): Rupture {
  const kind = KINDS[f.kind], total = faultLength(f);
  const length = Math.min(kind.length(mw), total);
  let from = centre - length / 2, to = centre + length / 2;
  if (from < 0) { to -= from; from = 0; }
  if (to > total) { from -= to - total; to = total; }
  from = Math.max(0, from);

  const trace: [number, number][] = [];
  for (let s = from; ; s = Math.min(to, s + SEGMENT_KM / 2)) {
    const p = pointAt(f, s), previous = trace[trace.length - 1];
    trace.push([previous ? p.lon - 360 * Math.round((p.lon - previous[0]) / 360) : p.lon, p.lat]); // continuous across 180°
    if (s >= to) break;
  }

  const count = Math.max(1, Math.round((to - from) / SEGMENT_KM));
  const piece = (to - from) / count;
  const planes: Omit<FaultSegment, 'slipM'>[] = [];
  for (let i = 0; i < count; i++) {
    const p = pointAt(f, from + (i + 0.5) * piece);
    let strike = p.heading, dip = kind.dip, top = kind.top;
    if (f.megathrust) {
      const [s1, d1, t1] = f.megathrust[p.k], [s2, d2, t2] = f.megathrust[Math.min(p.k + 1, f.points.length - 1)];
      strike = p.t < 0.5 ? s1 : s2; // a trench's strike from Slab2 (or PB2002 polarity): the fault dips to its right
      dip = d1 + (d2 - d1) * p.t;
      top = t1 + (t2 - t1) * p.t;
      dip = Math.min(35, Math.max(5, dip));
    }
    const width = kind.width(mw, dip, top);
    // Okada's plane is placed by the centre of its surface projection; a thrust's top edge sits on the trace.
    const offset = f.kind === 'subduction' || f.kind === 'convergent' ? (width / 2) * Math.cos(dip * RAD) : 0;
    const [lon, lat] = offset ? travel(p.lat, p.lon, strike + 90, offset) : [p.lon, p.lat];
    planes.push({ lat, lon, strike, dip, rake: kind.rake(f), lengthKm: piece, widthKm: width, topKm: top });
  }
  return { from, to, trace, mw, segments: withMagnitude(planes, mw) };
}

/** GeoJSON of every fault, for the globe. */
export function faultFeatures(faults: Fault[]) {
  return faults.map(f => ({ type: 'Feature' as const, properties: { kind: f.kind }, geometry: { type: 'LineString' as const, coordinates: f.points } }));
}
