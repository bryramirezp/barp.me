// Orbital mechanics shared by the page and the scripts: mean elements from a GP (TLE) set, their J2 secular drift,
// Kepler's equation, and the frames. The GPU runs the same model in layer.ts; this CPU copy picks satellites, breaks
// them, and is what scripts/kessler/validate.ts checks against SGP4.
//
// Units: lengths in Earth radii (ER) unless named km, angles in radians, time in minutes, as in SGP4.

export const RE_KM = 6378.135; // WGS-72 equatorial radius, the one SGP4 uses
export const MU = 398600.8; // km³/s², WGS-72
export const J2 = 0.001082616;
export const J3 = -0.00000253881;
export const KE = 60 / Math.sqrt(RE_KM ** 3 / MU); // √μ in ER^1.5 / min
const TWO_PI = 2 * Math.PI;
const RAD = Math.PI / 180;

/** One object's orbit as published in a GP (OMM) set. */
export interface GpElements {
  epochMs: number;
  meanMotion: number; // rev/day (Kozai mean, as in a TLE)
  eccentricity: number;
  inclination: number; // deg
  raan: number; // deg
  argPerigee: number; // deg
  meanAnomaly: number; // deg
  ndot: number; // the TLE's first-derivative field: ṅ/2, rev/day²
}

/** Mean elements with their J2 secular rates, ready to evaluate at any time. */
export interface MeanOrbit {
  epochMs: number;
  a: number; // ER
  e: number;
  i: number;
  raan: number;
  argp: number;
  m: number;
  raanDot: number; // rad/min
  argpDot: number; // rad/min
  n: number; // rad/min, Brouwer mean motion
  mDot: number; // rad/min, mean motion plus the J2 correction
  mDDot: number; // rad/min²: the half-ṅ term from the TLE, a stand-in for drag
}

/** J2 secular rates for a mean orbit (the leading terms of SGP4's initialisation). */
function withRates(epochMs: number, a: number, n: number, e: number, i: number, raan: number, argp: number, m: number, mDDot: number): MeanOrbit {
  const p = a * (1 - e * e), cosi = Math.cos(i), k = (1.5 * J2 * n) / (p * p);
  return {
    epochMs, a, e, i, raan, argp, m, mDDot, n,
    raanDot: -k * cosi,
    argpDot: 0.5 * k * (5 * cosi * cosi - 1),
    mDot: n + 0.5 * k * Math.sqrt(1 - e * e) * (3 * cosi * cosi - 1),
  };
}

/** Recovers the Brouwer mean motion and semi-major axis from a TLE's Kozai mean motion, as SGP4 does. */
export function fromGp(gp: GpElements): MeanOrbit {
  const n0 = (gp.meanMotion * TWO_PI) / 1440, e = gp.eccentricity, i = gp.inclination * RAD;
  const cosi = Math.cos(i), x3thm1 = 3 * cosi * cosi - 1, beta = Math.sqrt(1 - e * e), k2 = 0.5 * J2;
  const a1 = (KE / n0) ** (2 / 3);
  const d1 = (1.5 * k2 * x3thm1) / (a1 * a1 * beta * beta * beta);
  const a0 = a1 * (1 - d1 * (1 / 3 + d1 * (1 + (134 / 81) * d1)));
  const d0 = (1.5 * k2 * x3thm1) / (a0 * a0 * beta * beta * beta);
  const n = n0 / (1 + d0), a = a0 / (1 - d0);
  return withRates(gp.epochMs, a, n, e, i, gp.raan * RAD, gp.argPerigee * RAD, gp.meanAnomaly * RAD, (gp.ndot * TWO_PI) / (1440 * 1440));
}

/** A circular or elliptical orbit from osculating elements (used for fragments, which have no TLE). */
export function fromKeplerian(epochMs: number, aKm: number, e: number, i: number, raan: number, argp: number, m: number): MeanOrbit {
  const a = aKm / RE_KM;
  return withRates(epochMs, a, KE / Math.sqrt(a * a * a), e, i, raan, argp, m, 0);
}

export function solveKepler(m: number, e: number): number {
  let E = e < 0.8 ? m : Math.PI;
  for (let k = 0; k < 12; k++) {
    const f = E - e * Math.sin(E) - m, step = f / (1 - e * Math.cos(E));
    E -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  return E;
}

/**
 * Position (ER) and velocity (km/s) in the TEME frame at a time: the secular drift above, then SGP4's long-period (J3)
 * and short-period (J2) terms, without SGP4's drag and deep-space terms. layer.ts runs the same steps on the GPU.
 */
export function stateAt(o: MeanOrbit, ms: number, out = { r: [0, 0, 0], v: [0, 0, 0] }) {
  const t = (ms - o.epochMs) / 60000;
  const mp = o.m + o.mDot * t + o.mDDot * t * t, nodep = o.raan + o.raanDot * t, argpp = o.argp + o.argpDot * t;
  const am = o.a, ep = o.e, cosi = Math.cos(o.i), sini = Math.sin(o.i);
  const j3oj2 = J3 / J2, aycof = -0.5 * j3oj2 * sini;
  const xlcof = Math.abs(1 + cosi) > 1.5e-12 ? (-0.25 * j3oj2 * sini * (3 + 5 * cosi)) / (1 + cosi) : (-0.25 * j3oj2 * sini * (3 + 5 * cosi)) / 1.5e-12;
  // Long-period periodics, then Kepler's equation for the argument of latitude.
  const axnl = ep * Math.cos(argpp);
  let temp = 1 / (am * (1 - ep * ep));
  const aynl = ep * Math.sin(argpp) + temp * aycof;
  const xl = mp + argpp + nodep + temp * xlcof * axnl;
  const u = (((xl - nodep) % TWO_PI) + TWO_PI) % TWO_PI;
  let eo1 = u, sineo1 = 0, coseo1 = 1;
  for (let k = 0; k < 12; k++) {
    sineo1 = Math.sin(eo1); coseo1 = Math.cos(eo1);
    let step = (u - aynl * coseo1 + axnl * sineo1 - eo1) / (1 - coseo1 * axnl - sineo1 * aynl);
    step = Math.max(-0.95, Math.min(0.95, step));
    eo1 += step;
    if (Math.abs(step) < 1e-12) break;
  }
  sineo1 = Math.sin(eo1); coseo1 = Math.cos(eo1);
  // Short-period periodics.
  const ecose = axnl * coseo1 + aynl * sineo1, esine = axnl * sineo1 - aynl * coseo1;
  const el2 = axnl * axnl + aynl * aynl, pl = am * (1 - el2), rl = am * (1 - ecose);
  const rdotl = (Math.sqrt(am) * esine) / rl, rvdotl = Math.sqrt(pl) / rl, betal = Math.sqrt(1 - el2);
  temp = esine / (1 + betal);
  const sinu = (am / rl) * (sineo1 - aynl - axnl * temp), cosu = (am / rl) * (coseo1 - axnl + aynl * temp);
  let su = Math.atan2(sinu, cosu);
  const sin2u = 2 * cosu * sinu, cos2u = 1 - 2 * sinu * sinu;
  temp = 1 / pl;
  const temp1 = 0.5 * J2 * temp, temp2 = temp1 * temp;
  const con41 = 3 * cosi * cosi - 1, x1mth2 = 1 - cosi * cosi, x7thm1 = 7 * cosi * cosi - 1;
  const mrt = rl * (1 - 1.5 * temp2 * betal * con41) + 0.5 * temp1 * x1mth2 * cos2u;
  su -= 0.25 * temp2 * x7thm1 * sin2u;
  const xnode = nodep + 1.5 * temp2 * cosi * sin2u;
  const xinc = o.i + 1.5 * temp2 * cosi * sini * cos2u;
  const mvt = rdotl - (o.n * temp1 * x1mth2 * sin2u) / KE;
  const rvdot = rvdotl + (o.n * temp1 * (x1mth2 * cos2u + 1.5 * con41)) / KE;
  const sinsu = Math.sin(su), cossu = Math.cos(su), snod = Math.sin(xnode), cnod = Math.cos(xnode), sinI = Math.sin(xinc), cosI = Math.cos(xinc);
  const xmx = -snod * cosI, xmy = cnod * cosI;
  const ux = xmx * sinsu + cnod * cossu, uy = xmy * sinsu + snod * cossu, uz = sinI * sinsu;
  const vx = xmx * cossu - cnod * sinsu, vy = xmy * cossu - snod * sinsu, vz = sinI * cossu;
  const vkm = (RE_KM * KE) / 60;
  out.r[0] = mrt * ux; out.r[1] = mrt * uy; out.r[2] = mrt * uz;
  out.v[0] = (mvt * ux + rvdot * vx) * vkm; out.v[1] = (mvt * uy + rvdot * vy) * vkm; out.v[2] = (mvt * uz + rvdot * vz) * vkm;
  return out;
}

/** Osculating elements from a TEME state (r in km, v in km/s). */
export function elementsFromState(r: number[], v: number[], epochMs: number): MeanOrbit | null {
  const rn = Math.hypot(r[0], r[1], r[2]), v2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2, rv = r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
  const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]], hn = Math.hypot(h[0], h[1], h[2]);
  const energy = v2 / 2 - MU / rn;
  if (energy >= 0) return null; // escaped
  const a = -MU / (2 * energy);
  const ev = [0, 1, 2].map(k => ((v2 - MU / rn) * r[k] - rv * v[k]) / MU), e = Math.hypot(ev[0], ev[1], ev[2]);
  if (a * (1 - e) < RE_KM + 100) return null; // the perigee is in the atmosphere: down within an orbit
  const i = Math.acos(h[2] / hn);
  const node = [-h[1], h[0]], nn = Math.hypot(node[0], node[1]);
  const raan = nn > 1e-9 ? Math.atan2(node[1], node[0]) : 0;
  // Argument of latitude, and of perigee measured from the node.
  const ux = nn > 1e-9 ? [node[0] / nn, node[1] / nn, 0] : [1, 0, 0];
  const uy = [h[1] * ux[2] - h[2] * ux[1], h[2] * ux[0] - h[0] * ux[2], h[0] * ux[1] - h[1] * ux[0]].map(c => c / hn);
  const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const u = Math.atan2(dot(r, uy), dot(r, ux));
  let argp = 0, nu = u;
  if (e > 1e-7) { argp = Math.atan2(dot(ev, uy), dot(ev, ux)); nu = u - argp; }
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  return fromKeplerian(epochMs, a, e, i, raan, argp, E - e * Math.sin(E));
}

/**
 * Mean elements whose stateAt reproduces a TEME state (r in km, v in km/s) at that time. Osculating elements read
 * straight from the state would get the J2 short-period terms added a second time by stateAt, about 15 km off in low
 * orbit. Each pass shifts the state handed to elementsFromState by what stateAt missed; a few passes reach metres.
 */
export function meanFromState(r: number[], v: number[], epochMs: number, passes = 8): MeanOrbit | null {
  const gr = r.slice(), gv = v.slice();
  let mean = elementsFromState(gr, gv, epochMs);
  for (let k = 0; k < passes && mean; k++) {
    const s = stateAt(mean, epochMs);
    for (let c = 0; c < 3; c++) { gr[c] += r[c] - s.r[c] * RE_KM; gv[c] += v[c] - s.v[c]; }
    mean = elementsFromState(gr, gv, epochMs) ?? mean;
  }
  return mean;
}

/** Greenwich mean sidereal time (IAU 1982, as SGP4's gstime), radians. */
export function gmst(ms: number): number {
  const jd = ms / 86400000 + 2440587.5, t = (jd - 2451545) / 36525;
  const seconds = -6.2e-6 * t ** 3 + 0.093104 * t * t + (876600 * 3600 + 8640184.812866) * t + 67310.54841;
  return ((((seconds * RAD) / 240) % TWO_PI) + TWO_PI) % TWO_PI;
}

/** Altitude above the reference sphere, km, of a TEME position in ER. */
export const altitudeKm = (r: number[]) => (Math.hypot(r[0], r[1], r[2]) - 1) * RE_KM;
export const periodMin = (o: MeanOrbit) => TWO_PI / o.mDot;
export const perigeeKm = (o: MeanOrbit) => (o.a * (1 - o.e) - 1) * RE_KM;
export const apogeeKm = (o: MeanOrbit) => (o.a * (1 + o.e) - 1) * RE_KM;
