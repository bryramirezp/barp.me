// Phase 4: Orion's skip entry on 11 December 2022, from entry interface (121.92 km) to splashdown.
//
// The crew module flies on its lift: L/D ≈ 0.27 with the centre of mass offset (ASSUMPTION, Apollo-like capsule).
// It steers by rolling: the bank angle σ tilts the lift away from "up". On the first dive it banks little (lift mostly
// up), skips back out of the thick air, then re-enters with the lift turned partly sideways. σ for the first dive is
// solved so the drogues deploy at 17:36 UTC (flight: parachute sequence began 09:36 PST); time and speed at splashdown
// then come out of the physics, along with the g-load and the heating.
//
// Heating at the stagnation point: convective by Sutton–Graves, q = k·sqrt(ρ/rn)·V³, plus radiative heating from the
// glowing shock layer by the Tauber–Sutton correlation (J. Spacecraft Rockets 28(1), 1991), which matters above
// ~10 km/s. The shield surface temperature is the radiative-equilibrium value, T = (q/(εσ))^¼.

import { DEG, G0 } from './consts.ts';
import { atmosphere } from './atmosphere.ts';
import { earthGravity } from './gravity.ts';
import { rk4 } from './integrate.ts';
import { altitude, ecef, ecefToEci, gmst, julian, relativeVelocity, flightPathAngle } from './frames.ts';
import { add, cross, dot, norm, scale, unit, type V3 } from './vec.ts';
import { newton } from './solve.ts';

export const EI_UTC = new Date(Date.UTC(2022, 11, 11, 17, 20, 11)); // AAS 23-363
export const EI_ALTITUDE = 121_920; // 400,000 ft
export const EI_SPEED = 10_989; // 24,581 mph (IAC 2023)
export const DROGUE_UTC = new Date(Date.UTC(2022, 11, 11, 17, 36, 0)); // "parachute deployments began at 09:36 PST"
export const SPLASH_UTC = new Date(Date.UTC(2022, 11, 11, 17, 40, 13)); // AAS 23-363
export const SPLASH_SITE = { lat: 29.0, lon: -118.3 }; // near Guadalupe Island, Baja California (ASSUMPTION: no coordinates published)

export const CM_MASS = 9_300; // kg, nominal landed mass 9,299 kg (Orion by the Numbers)
export const CM_AREA = (Math.PI * 5 * 5) / 4; // 5 m heat shield
export const CM_CD = 1.3; // ASSUMPTION, hypersonic capsule
export const CM_LD = 0.27; // ASSUMPTION
export const NOSE_RADIUS = 6; // m, ASSUMPTION (heat shield's spherical radius)
export const EI_FPA = -5.8; // deg, ASSUMPTION: typical lunar-return entry angle
const SG_K = 1.7415e-4; // Sutton–Graves constant for air, SI
// Tauber–Sutton velocity function for Earth, f(V) in W/cm² (V in km/s).
const TS_F: [number, number][] = [[9, 1.5], [9.25, 4.3], [9.5, 9.7], [9.75, 19.5], [10, 35], [10.25, 55], [10.5, 81], [10.75, 115], [11, 151], [11.5, 238], [12, 359], [12.5, 495], [13, 660]];
function radiativeHeating(rho: number, V: number): number {
  const vk = V / 1000;
  if (vk <= TS_F[0][0] || rho <= 0) return 0;
  let fv = TS_F[TS_F.length - 1][1];
  for (let i = 1; i < TS_F.length; i++) {
    if (vk <= TS_F[i][0]) {
      const [v0, f0] = TS_F[i - 1], [v1, f1] = TS_F[i];
      fv = f0 + ((f1 - f0) * (vk - v0)) / (v1 - v0);
      break;
    }
  }
  const a = Math.min(0.5, 1.072e6 * Math.pow(V, -1.88) * Math.pow(rho, -0.325)); // 0.5: the correlation's cap for large noses
  return 4.736e4 * Math.pow(NOSE_RADIUS, a) * Math.pow(rho, 1.22) * fv * 1e4; // W/m²
}
const EMISSIVITY = 0.85;
const SIGMA_SB = 5.670374e-8;

// Parachutes (NASA, Orion fun facts): two 23 ft drogues, three 116 ft mains.
const DROGUE_AREA = 2 * (Math.PI * (7.0 / 2) ** 2);
const MAIN_AREA = 3 * (Math.PI * (35.36 / 2) ** 2);
const DROGUE_CD = 0.55; // ASSUMPTION
const MAIN_CD = 0.8; // ASSUMPTION
export const DROGUE_ALTITUDE = 7_600; // m (25,000 ft), ASSUMPTION
export const MAIN_ALTITUDE = 1_500; // m, ASSUMPTION fitted so drogues-to-splashdown takes the flown ~4 min
const SECOND_BANK = 65; // deg after the skip, ASSUMPTION

export interface EntrySample {
  t: number; // s after entry interface
  r: V3;
  alt: number;
  speed: number; // relative to the air, m/s
  g: number; // aerodynamic deceleration, g
  q: number; // convective plus radiative heat flux, W/m²
  temp: number; // shield surface, K
  fpa: number; // deg
  phase: 'entry' | 'drogue' | 'main';
}

export interface EntryResult {
  samples: EntrySample[];
  firstDip: { t: number; alt: number };
  skipApex: { t: number; alt: number } | null;
  peakG: { t: number; g: number };
  peakHeat: { t: number; q: number; temp: number };
  drogue: { t: number; speed: number } | null;
  main: { t: number; speed: number } | null;
  splash: { t: number; speed: number; lat: number; lon: number } | null;
}

export interface EntryParams {
  bank: number; // deg, first dive
  eiLat: number; // deg
  eiLon: number; // deg
  heading: number; // deg from north at EI
}

/** Entry interface state in ECI at EI_UTC. */
function eiState(p: EntryParams): { r: V3; v: V3 } {
  const theta = gmst(julian(EI_UTC));
  const r = ecefToEci(ecef(p.eiLat * DEG, p.eiLon * DEG, EI_ALTITUDE), theta);
  const up = unit(r);
  const east = unit(cross([0, 0, 1], up));
  const north = cross(up, east);
  const horiz = add(scale(north, Math.cos(p.heading * DEG)), scale(east, Math.sin(p.heading * DEG)));
  const g = EI_FPA * DEG;
  const v = scale(add(scale(horiz, Math.cos(g)), scale(up, Math.sin(g))), EI_SPEED);
  return { r, v };
}

/** Geodetic latitude/longitude (deg) of an ECI point at t seconds after EI. */
function groundPoint(r: V3, t: number) {
  const theta = gmst(julian(EI_UTC)) + 7.2921159e-5 * t;
  const c = Math.cos(-theta), s = Math.sin(-theta);
  const x = c * r[0] - s * r[1], y = s * r[0] + c * r[1];
  const lat = Math.atan2(r[2], Math.hypot(x, y) * (1 - 0.00669438)) / DEG;
  return { lat, lon: Math.atan2(y, x) / DEG };
}

export function simulateEntry(p: EntryParams, opts: { record?: boolean } = {}): EntryResult {
  const record = opts.record ?? true;
  const { r: r0, v: v0 } = eiState(p);
  let phase: EntrySample['phase'] = 'entry';
  let pastDip = false;
  let pastApex = false;
  let lastAlt = EI_ALTITUDE;
  let firstDip = { t: 0, alt: Infinity };
  let skipApex: EntryResult['skipApex'] = null;
  let peakG = { t: 0, g: 0 };
  let peakHeat = { t: 0, q: 0, temp: 0 };
  let drogue: EntryResult['drogue'] = null;
  let main: EntryResult['main'] = null;
  let splash: EntryResult['splash'] = null;
  const samples: EntrySample[] = [];

  const aero = (t: number, r: V3, v: V3) => {
    const alt = altitude(r);
    const air = atmosphere(alt);
    const vr = relativeVelocity(r, v);
    const V = norm(vr);
    const q = 0.5 * air.rho * V * V;
    const vh = scale(vr, 1 / V);
    let cdA = CM_CD * CM_AREA;
    let lift: V3 = [0, 0, 0];
    if (phase === 'entry') {
      const up = unit(r);
      const upPerp = unit(add(up, scale(vh, -dot(up, vh))));
      const side = cross(vh, upPerp);
      const bank = (pastApex ? SECOND_BANK : p.bank) * DEG;
      const ldir = add(scale(upPerp, Math.cos(bank)), scale(side, Math.sin(bank)));
      lift = scale(ldir, (q * cdA * CM_LD) / CM_MASS);
    } else {
      // Canopies take a few seconds to fill (ASSUMPTION: 6 s, linear); the mains open behind the drogues they replace.
      const fill = (since: number) => Math.min(1, Math.max(0, since / 6));
      if (phase === 'drogue') cdA += DROGUE_CD * DROGUE_AREA * fill(t - (drogue?.t ?? t));
      else cdA += DROGUE_CD * DROGUE_AREA * (1 - fill(t - (main?.t ?? t))) + MAIN_CD * MAIN_AREA * fill(t - (main?.t ?? t));
    }
    const drag = scale(vh, (-q * cdA) / CM_MASS);
    return { acc: add(drag, lift), V, rho: air.rho, alt };
  };

  const f = (t: number, y: number[]) => {
    const r: V3 = [y[0], y[1], y[2]];
    const v: V3 = [y[3], y[4], y[5]];
    const a = add(earthGravity(r), aero(t, r, v).acc);
    return [v[0], v[1], v[2], a[0], a[1], a[2]];
  };

  let y = [...r0, ...v0];
  let t = 0;
  let nextSample = 0;
  for (let i = 0; i < 200_000; i++) {
    const dt = phase === 'entry' ? 0.1 : 0.02;
    y = rk4(f, t, y, dt);
    t += dt;
    const r: V3 = [y[0], y[1], y[2]];
    const v: V3 = [y[3], y[4], y[5]];
    const a = aero(t, r, v);
    const gl = norm(a.acc) / G0;
    const qconv = phase === 'entry' ? SG_K * Math.sqrt(a.rho / NOSE_RADIUS) * a.V ** 3 + radiativeHeating(a.rho, a.V) : 0;
    const temp = Math.pow(qconv / (EMISSIVITY * SIGMA_SB), 0.25);
    if (phase === 'entry' && gl > peakG.g) peakG = { t, g: gl };
    if (qconv > peakHeat.q) peakHeat = { t, q: qconv, temp };
    // Skip bookkeeping: first minimum of altitude, then the apex of the skip.
    if (!pastDip && a.alt > lastAlt && a.alt < 100_000) {
      pastDip = true;
      firstDip = { t, alt: lastAlt };
    } else if (pastDip && !pastApex && a.alt < lastAlt) {
      pastApex = true;
      skipApex = { t, alt: lastAlt };
    }
    lastAlt = a.alt;
    if (phase === 'entry' && a.alt <= DROGUE_ALTITUDE) {
      phase = 'drogue';
      drogue = { t, speed: a.V };
    } else if (phase === 'drogue' && a.alt <= MAIN_ALTITUDE) {
      phase = 'main';
      main = { t, speed: a.V };
    }
    if (record && t >= nextSample) {
      samples.push({ t, r, alt: a.alt, speed: a.V, g: gl, q: qconv, temp, fpa: flightPathAngle(r, relativeVelocity(r, v)) / DEG, phase });
      nextSample = t + (phase === 'entry' ? 1 : 5);
    }
    if (a.alt <= 0) {
      const gp = groundPoint(r, t);
      splash = { t, speed: a.V, lat: gp.lat, lon: gp.lon };
      if (record) samples.push({ t, r, alt: 0, speed: a.V, g: gl, q: 0, temp, fpa: flightPathAngle(r, relativeVelocity(r, v)) / DEG, phase });
      break;
    }
    if (t > 3600 * 3) break; // skipped out for good
  }
  return { samples, firstDip, skipApex, peakG, peakHeat, drogue, main, splash };
}

/**
 * Solve the first-dive bank angle and the entry interface's latitude and longitude so the drogues deploy at
 * DROGUE_UTC and Orion lands at SPLASH_SITE. The heading at entry interface stays an assumption (it sets where the
 * entry comes from, which only moves the start of the track).
 */
export function solveEntry(start: EntryParams = DEFAULT_ENTRY) {
  const target = (DROGUE_UTC.getTime() - EI_UTC.getTime()) / 1000;
  const run = (x: number[]) => simulateEntry({ ...start, bank: x[0], eiLat: x[1], eiLon: x[2] }, { record: false });
  const sol = newton((x) => {
    const r = run(x);
    if (!r.drogue || !r.splash) return [100, 100, 100];
    return [(r.drogue.t - target) / 5, (r.splash.lat - SPLASH_SITE.lat) / 0.05, (r.splash.lon - SPLASH_SITE.lon) / 0.05];
  }, [start.bank, start.eiLat, start.eiLon], { steps: [0.1, 0.02, 0.02], maxStep: [5, 3, 3], tol: [0.4, 1, 1], iterations: 30 });
  const params = { ...start, bank: sol.x[0], eiLat: sol.x[1], eiLon: sol.x[2] };
  return { params, result: simulateEntry(params), converged: sol.converged };
}

/** Solved by solveEntry(): see scripts/vuelo/SIM-SPEC.md, phase 4. Heading is an assumption. */
export const DEFAULT_ENTRY: EntryParams = { bank: 71.0004, eiLat: 13.8988, eiLon: -171.5347, heading: 57.9 };
