// Phase 3: from core stage separation to the lunar flyby.
//
// The ICPS (with Orion and the stage adapter on top) coasts in the insertion orbit, raises its perigee at apogee,
// coasts to the translunar injection, burns until the trajectory reaches a target energy, and then Orion coasts to the
// Moon. Coasts use Dormand–Prince with Earth's gravity and J2 plus the Moon and the Sun; burns use RK4 with the RL10's
// thrust along the inertial velocity (prograde), which is close to what a guided upper-stage burn does.
//
// What is targeted: the perigee after the raise (185 km, published), and for the TLI the cutoff energy and the launch
// azimuth, solved so the flyby passes 130 km above the Moon at the time it happened (both published). What comes out
// and is checked: the raise burn's length, the TLI's length and the speed at TLI cutoff; the flyby geometry and the
// orbit's inclination come out too. Orion's own correction burns are not simulated.

import { DEG, G0, MU_EARTH, MU_MOON, MU_SUN, R_MOON } from './consts.ts';
import { earthGravity, thirdBody } from './gravity.ts';
import { dopri, rk4 } from './integrate.ts';
import { elements, julian } from './frames.ts';
import { moonPosition, moonVelocity, sunPosition } from './ephem.ts';
import { norm, sub, unit, type V3 } from './vec.ts';
import * as S from './sls.ts';
import { simulateAscent, solveAscent, DEFAULT_ASCENT, type AscentParams, type AscentResult } from './ascent.ts';
import { newton } from './solve.ts';

export const T_PRM = 3082; // T+51:22, 07:40:40 UTC
export const T_TLI = 5367; // T+1:29:27, 08:17:11 UTC
export const PRM_TARGET_PERIGEE = 185_200; // 100 nmi (IAC 2023)
export const FLYBY_ALTITUDE = 130_000; // m above the Moon (Wikipedia)
export const FLYBY_UTC = new Date(Date.UTC(2022, 10, 21, 12, 57)); // closest approach (Wikipedia)

/** An upper-stage engine: vacuum thrust (N) and specific impulse (s). */
export interface Engine {
  thrust: number;
  isp: number;
}
export const RL10B2: Engine = { thrust: S.RL10_F, isp: S.RL10_ISP };

export interface Point {
  t: number; // s after liftoff
  r: V3;
  v: V3;
}

export interface UpperResult {
  ascent: AscentResult;
  prm: { start: number; end: number; perigee: number };
  tli: { start: number; end: number; speed: number; energy: number };
  /** Points along the coasts and burns (about every minute near Earth, every ~10 min on the way out). */
  path: Point[];
  flyby: { t: number; altitude: number; rel: V3; moon: V3; speed: number } | null;
  icpsPropLeft: number;
}

export interface MissionParams {
  ascent: AscentParams;
  tliEnergy: number; // J/kg, cutoff when the Earth-relative specific energy reaches this
  tliPitch?: number; // deg above prograde during the TLI (ASSUMPTION: the ICPS's guided steering is not published)
  tliShift?: number; // s added to the published TLI ignition time (0 = 08:17:11 UTC)
}

/** Gravity of Earth (J2), Moon and Sun at time t (s after liftoff). */
function accel(t: number, r: V3, liftoffJd: number): V3 {
  const jd = liftoffJd + t / 86400;
  const g = earthGravity(r);
  const m = thirdBody(r, moonPosition(jd), MU_MOON);
  const s = thirdBody(r, sunPosition(jd), MU_SUN);
  return [g[0] + m[0] + s[0], g[1] + m[1] + s[1], g[2] + m[2] + s[2]];
}

export function coast(t0: number, y0: number[], t1: number, jd0: number, path: Point[], every: number, stop?: (t: number, y: number[]) => boolean) {
  let next = t0 + every;
  const f = (t: number, y: number[]) => {
    const a = accel(t, [y[0], y[1], y[2]], jd0);
    return [y[3], y[4], y[5], a[0], a[1], a[2]];
  };
  return dopri(f, t0, y0, t1, 10, {
    rtol: 1e-11,
    atol: 1e-4,
    hMax: 600,
    onStep: (t, y) => {
      if (t >= next) {
        path.push({ t, r: [y[0], y[1], y[2]], v: [y[3], y[4], y[5]] });
        next = t + every;
      }
      return stop?.(t, y) ?? false;
    },
  });
}

/** Prograde RL10 burn with RK4 until done(y) turns true; interpolates the cutoff inside the last step. */
/** Burn until done(y) ≥ 0, or until the mass falls to minMass (propellant exhausted: the result says so). */
export function burn(t0: number, y0: number[], jd0: number, path: Point[], done: (y: number[]) => number, pitch = 0, engine: Engine = RL10B2, minMass = 0) {
  const mdot = engine.thrust / (engine.isp * G0);
  const f = (t: number, y: number[]) => {
    const r: V3 = [y[0], y[1], y[2]];
    const v: V3 = [y[3], y[4], y[5]];
    const a = accel(t, r, jd0);
    // Prograde, tilted by `pitch` towards local up within the orbit plane.
    const pv = unit(v);
    const up = unit(r);
    const u = pitch === 0 ? pv : unit([pv[0] * Math.cos(pitch) + up[0] * Math.sin(pitch), pv[1] * Math.cos(pitch) + up[1] * Math.sin(pitch), pv[2] * Math.cos(pitch) + up[2] * Math.sin(pitch)]);
    const k = engine.thrust / y[6];
    return [v[0], v[1], v[2], a[0] + u[0] * k, a[1] + u[1] * k, a[2] + u[2] * k, -mdot];
  };
  const dt = 0.5;
  let t = t0;
  let y = y0.slice();
  let d0 = done(y);
  let exhausted = false;
  for (let i = 0; i < 20000; i++) {
    const yn = rk4(f, t, y, dt);
    if (yn[6] <= minMass) {
      exhausted = true;
      y = yn;
      t += dt;
      break;
    }
    const d1 = done(yn);
    if (d1 >= 0) {
      const k = d0 === d1 ? 1 : Math.min(1, Math.max(0, -d0 / (d1 - d0)));
      y = y.map((v, j) => v + (yn[j] - v) * k);
      t += dt * k;
      break;
    }
    y = yn;
    t += dt;
    d0 = d1;
    if (i % 20 === 0) path.push({ t, r: [y[0], y[1], y[2]], v: [y[3], y[4], y[5]] });
  }
  path.push({ t, r: [y[0], y[1], y[2]], v: [y[3], y[4], y[5]] });
  return { t, y, exhausted };
}

export function simulateMission(p: MissionParams, ascent?: AscentResult): UpperResult {
  const asc = ascent ?? simulateAscent(p.ascent);
  const jd0 = julian(p.ascent.liftoff);
  const path: Point[] = [];
  const f = asc.final;
  // 1. coast to the perigee raise
  let s = coast(f.t, [...f.r, ...f.v], T_PRM, jd0, path, 30);
  // 2. perigee raise: prograde until the perigee reaches its target
  let b = burn(T_PRM, [...s.y, f.mass], jd0, path, (y) => elements([y[0], y[1], y[2]], [y[3], y[4], y[5]]).perigee - PRM_TARGET_PERIGEE);
  const prm = { start: T_PRM, end: b.t, perigee: elements([b.y[0], b.y[1], b.y[2]], [b.y[3], b.y[4], b.y[5]]).perigee };
  // 3. coast to TLI
  const tTli = T_TLI + (p.tliShift ?? 0);
  s = coast(b.t, b.y.slice(0, 6), tTli, jd0, path, 30);
  // 4. TLI: prograde until the energy target
  const energy = (y: number[]) => 0.5 * (y[3] ** 2 + y[4] ** 2 + y[5] ** 2) - MU_EARTH / Math.hypot(y[0], y[1], y[2]);
  b = burn(tTli, [...s.y, b.y[6]], jd0, path, (y) => energy(y) - p.tliEnergy, (p.tliPitch ?? 0) * DEG);
  const tli = { start: tTli, end: b.t, speed: Math.hypot(b.y[3], b.y[4], b.y[5]), energy: energy(b.y) };
  const icpsPropLeft = b.y[6] - (S.ICPS_DRY + S.OSA + (S.ORION_GROSS - S.SM_FAIRINGS - S.LAS));
  // 5. Orion coasts to the Moon (ICPS separation and Orion's correction burns are not modelled); find closest approach.
  let best = { d: Infinity, t: 0, y: [] as number[] };
  const hist: { t: number; y: number[] }[] = [];
  coast(b.t, b.y.slice(0, 6), b.t + 8 * 86400, jd0, path, 600, (t, y) => {
    const m = moonPosition(jd0 + t / 86400);
    const d = norm(sub([y[0], y[1], y[2]], m));
    hist.push({ t, y });
    if (d < best.d) best = { d, t, y };
    return best.d < 5e7 && d > best.d * 1.5; // well past closest approach
  });
  let flyby: UpperResult['flyby'] = null;
  if (best.d < Infinity) {
    // Refine around the closest recorded step with 1 s RK4 steps.
    const i = hist.findIndex((h) => h.t === best.t);
    const start = hist[Math.max(0, i - 1)];
    const fc = (t: number, y: number[]) => {
      const a = accel(t, [y[0], y[1], y[2]], jd0);
      return [y[3], y[4], y[5], a[0], a[1], a[2]];
    };
    let t = start.t;
    let y = start.y;
    const end = hist[Math.min(hist.length - 1, i + 1)].t;
    let fine = { d: Infinity, t, y };
    while (t < end) {
      y = rk4(fc, t, y, 1);
      t += 1;
      const d = norm(sub([y[0], y[1], y[2]], moonPosition(jd0 + t / 86400)));
      if (d < fine.d) fine = { d, t, y };
    }
    const moon = moonPosition(jd0 + fine.t / 86400);
    const rel = sub([fine.y[0], fine.y[1], fine.y[2]], moon);
    const vrel = sub([fine.y[3], fine.y[4], fine.y[5]], moonVelocity(jd0 + fine.t / 86400));
    flyby = { t: fine.t, altitude: fine.d - R_MOON, rel, moon, speed: norm(vrel) };
  }
  return { ascent: asc, prm, tli, path, flyby, icpsPropLeft };
}

/**
 * Aim at the Moon. For a launch azimuth, solve the TLI cutoff energy and a shift of the TLI ignition time so the coast
 * passes FLYBY_ALTITUDE above the Moon at FLYBY_UTC. Each azimuth re-solves the ascent.
 */
export function solveFlyby(azimuth: number, start: MissionParams = DEFAULT_MISSION) {
  const asc = solveAscent({ ...start.ascent, azimuth });
  const target = (FLYBY_UTC.getTime() - start.ascent.liftoff.getTime()) / 1000;
  const run = (x: number[]) => simulateMission({ ascent: asc.params, tliEnergy: x[1] * 1e6, tliShift: x[0], tliPitch: start.tliPitch }, asc.result);
  const residual = (x: number[]) => {
    const r = run(x);
    if (!r.flyby) return [1e3, 1e3];
    return [(r.flyby.altitude - FLYBY_ALTITUDE) / 1e3, (r.flyby.t - target) / 600];
  };
  const sol = newton(residual, [start.tliShift ?? -200, start.tliEnergy / 1e6], { steps: [2, 0.002], maxStep: [60, 0.05], tol: [2, 1], iterations: 30 });
  const params: MissionParams = { ...start, ascent: asc.params, tliShift: sol.x[0], tliEnergy: sol.x[1] * 1e6 };
  return { params, result: run(sol.x), converged: sol.converged };
}

/** Scan launch azimuths and keep the converged solution that needs the smallest shift of the TLI ignition time. */
export function solveMission(azimuths: number[] = [57.5, 60, 62.5, 65, 67.5, 70, 72.5], start: MissionParams = DEFAULT_MISSION) {
  let best: ReturnType<typeof solveFlyby> | null = null;
  for (const az of azimuths) {
    const s = solveFlyby(az, best?.params ?? start);
    if (s.converged && (!best || Math.abs(s.params.tliShift ?? 0) < Math.abs(best.params.tliShift ?? 0))) best = s;
  }
  return best;
}

/** Solved by solveMission() (34 s): see scripts/vuelo/SIM-SPEC.md, phase 3. */
export const DEFAULT_MISSION: MissionParams = {
  ascent: { ...DEFAULT_ASCENT, azimuth: 65, A: 0.3271, B: 0.0002663, kick: 3.6213 },
  tliEnergy: -1.01713e6, // J/kg (C3 ≈ −2.03 km²/s²)
  tliShift: -192.3, // the model's TLI must start 3 min 12 s before the published 08:17:11 to meet the Moon on time
};
