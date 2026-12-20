// Radiation a crew takes inside a capsule: the Van Allen belts and cosmic rays, as effective dose (mSv), the quantity
// radiation limits are written in.
//
// Field: Earth's eccentric dipole worked out from the IGRF-13 coefficients for 2020 (Schmidt's formulas): the axis
// meets the north at 80.6°N 72.7°W, and the dipole's centre sits 590 km from the Earth's centre, towards 22.7°N
// 137.0°E. That offset brings the inner belt down to a few hundred kilometres over the opposite side of the world: the
// South Atlantic Anomaly.
//
// Particles are trapped on field lines (McIlwain's L: how far out, in Earth radii, a line crosses the magnetic
// equator) and bounce between mirror points. Where a line would take them into the air they are lost, so the
// belts are empty below that and thin out towards it.
//
// Calibration, all inside spacecraft: on the ISS (400 km, 51.6°) about 0.5 mSv a day, a little over half of it from
// the South Atlantic Anomaly (DOSIS 3D, Berger et al. 2018); in deep space, cosmic rays at about 0.8 mSv a day
// (Artemis I's Orion, 22.3 mSv in 25.5 days); a trip out through the belts of a few mSv (Apollo crews took 1.8 to
// 11.4 mGy per mission, mostly there, English et al. 1973). Solar storms are left out.

import { DEG, R_EARTH } from '../vuelo/consts.ts';
import type { V3 } from '../vuelo/vec.ts';
import { atmosphere } from '../vuelo/atmosphere.ts';

const POLE: V3 = (() => {
  const la = 80.59 * DEG, lo = -72.68 * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
})();
const OFFSET_KM = 590;
const CENTRE: V3 = (() => {
  const la = 22.7 * DEG, lo = 137.0 * DEG, d = OFFSET_KM * 1000;
  return [d * Math.cos(la) * Math.cos(lo), d * Math.cos(la) * Math.sin(lo), d * Math.sin(la)];
})();
/**
 * Radius from the dipole's centre (Earth radii) below which trapped particles are lost: the top of the useful air,
 * about 200 km up, on the side where the ground is furthest from that centre (the South Atlantic).
 */
const LOSS = 1 + (OFFSET_KM + 200) / (R_EARTH / 1000);

/** mSv per hour at the heart of each belt, on the magnetic equator, behind a capsule's walls. */
export const INNER_PEAK = 15;
export const OUTER_PEAK = 4;
/** mSv per hour from cosmic rays in deep space. */
export const GCR_DEEP = 0.8 / 24;

export interface Dose {
  /** mSv per hour. */
  rate: number;
  trapped: number;
  cosmic: number;
  /** McIlwain L, Earth radii. */
  L: number;
  /** Degrees from the magnetic equator. */
  mlat: number;
  zone: 'inner' | 'outer' | 'saa' | null;
}

/** Where a point is in the dipole's frame: L and magnetic latitude. `p` is Earth-fixed, metres. */
export function magnetic(p: V3): { L: number; mlat: number; r: number } {
  const q: V3 = [p[0] - CENTRE[0], p[1] - CENTRE[1], p[2] - CENTRE[2]];
  const qn = Math.hypot(q[0], q[1], q[2]);
  const s = (q[0] * POLE[0] + q[1] * POLE[1] + q[2] * POLE[2]) / qn;
  const c2 = Math.max(1e-6, 1 - s * s);
  const r = qn / R_EARTH;
  return { L: r / c2, mlat: Math.asin(s) / DEG, r };
}

/** Dose rate at an Earth-fixed point `p` (metres). */
export function doseAt(p: V3): Dose {
  const { L, mlat, r } = magnetic(p);
  // Trapped particles: the belt's profile across field lines, the empty edge near the air, and how far along its
  // line the point is between the equator (all the line's particles pass) and the air (none do).
  let trapped = 0, inner = 0, outer = 0;
  if (r > LOSS && L < 12) {
    const along = Math.min(1, (r - LOSS) / Math.max(1e-6, L - LOSS));
    const edge = Math.min(1, (L - LOSS) / 0.3) ** 2;
    const reach = along ** 1.5 * edge;
    inner = INNER_PEAK * Math.exp(-(((Math.log(L) - Math.log(1.5)) / 0.2) ** 2)) * reach;
    outer = OUTER_PEAK * Math.exp(-(((L - 4.5) / 1.2) ** 2)) * reach;
    trapped = inner + outer;
  }
  // Cosmic rays: the field turns away those below a cutoff rigidity (Störmer, about 14.9/L² GV), and the solid
  // Earth hides part of the sky.
  const far = Math.hypot(p[0], p[1], p[2]) / R_EARTH;
  const cutoff = far > 12 ? 0 : 14.9 / L ** 2;
  const sky = (1 + Math.sqrt(Math.max(0, 1 - 1 / far ** 2))) / 2;
  // The air overhead stops most of them: about 0.03 µSv/h at sea level, a few µSv/h at airliner height.
  const air = Math.exp(-5.3 * (atmosphere(Math.max(0, far * R_EARTH - R_EARTH)).p / 101_325));
  const cosmic = ((GCR_DEEP * sky) / (1 + (cutoff / 4) ** 1.2)) * air;
  let zone: Dose['zone'] = null;
  if (trapped > 0.05) zone = inner >= outer ? (Math.hypot(p[0], p[1], p[2]) - R_EARTH < 1_500_000 ? 'saa' : 'inner') : 'outer';
  return { rate: trapped + cosmic, trapped, cosmic, L, mlat, zone };
}

/** Earth-fixed position of an inertial one, the Earth turned by `spin` radians. */
export function fixed(r: V3, spin: number): V3 {
  const c = Math.cos(spin), s = Math.sin(spin);
  return [c * r[0] + s * r[1], -s * r[0] + c * r[1], r[2]];
}

/**
 * A magnetic field line of shell `L`, at magnetic longitude `phi` (degrees), as Earth-fixed points (metres) from
 * where it leaves the air in the south to where it enters it in the north: r = L cos²λ in the dipole's frame.
 */
export function fieldLine(L: number, phi: number, steps = 64): V3[] {
  const top = Math.acos(Math.sqrt(Math.min(1, LOSS / L)));
  // Two axes across the dipole's equator.
  const a = Math.abs(POLE[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = norm([a[1] * POLE[2] - a[2] * POLE[1], a[2] * POLE[0] - a[0] * POLE[2], a[0] * POLE[1] - a[1] * POLE[0]]);
  const e2 = norm([POLE[1] * e1[2] - POLE[2] * e1[1], POLE[2] * e1[0] - POLE[0] * e1[2], POLE[0] * e1[1] - POLE[1] * e1[0]]);
  const ph = phi * DEG;
  const out: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const lam = -top + (2 * top * i) / steps;
    const r = L * Math.cos(lam) ** 2 * R_EARTH;
    const c = Math.cos(lam), sn = Math.sin(lam);
    const d = [0, 1, 2].map((k) => c * (Math.cos(ph) * e1[k] + Math.sin(ph) * e2[k]) + sn * POLE[k]);
    out.push([CENTRE[0] + r * d[0], CENTRE[1] + r * d[1], CENTRE[2] + r * d[2]]);
  }
  return out;
}

function norm(v: number[]): number[] {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
}
