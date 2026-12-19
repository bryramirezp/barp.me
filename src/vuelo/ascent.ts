// SLS ascent from liftoff to core stage separation.
//
// State: ECI position and velocity, booster propellant (both boosters together) and core stage propellant.
// Forces: Earth gravity with J2, thrust (vacuum thrust minus nozzle exit area × ambient pressure), drag on the
// velocity relative to the rotating atmosphere.
//
// Guidance (ASSUMPTION, SLS's own tables are not published): vertical rise to clear the tower, a short pitch-over
// towards the launch azimuth, a gravity turn (thrust along the air-relative velocity) while the boosters burn, then
// linear-tangent steering, tan(pitch) = A − B·τ, the classic optimal law for a vacuum burn. A and B are solved so the
// core stage cuts off on the published insertion orbit with a set propellant reserve, as real closed-loop guidance
// would. MECO happens when the apogee reaches its target; its time, speed and acceleration then come out of the
// physics and are what get checked against the flight.

import { G0, DEG } from './consts.ts';
import { atmosphere } from './atmosphere.ts';
import { earthGravity } from './gravity.ts';
import { rk4 } from './integrate.ts';
import { altitude, ecef, ecefToEci, earthSpin, elements, gmst, julian, relativeVelocity, flightPathAngle, timeToApogee } from './frames.ts';
import { newton } from './solve.ts';
import { add, addScaled, cross, dot, norm, scale, unit, type V3 } from './vec.ts';
import * as S from './sls.ts';

export interface AscentParams {
  azimuth: number; // deg from north
  tVertical: number; // s
  kick: number; // deg
  kickDuration: number; // s
  A: number;
  B: number;
  gLimit: number; // in g, core-only phase
  targetApogee: number; // m
  targetPerigee: number; // m
  reserve: number; // kg of core propellant left at MECO
  targetApogeeTime: number; // s after liftoff
  liftoff: Date;
}

export const DEFAULT_ASCENT: AscentParams = {
  azimuth: 90,
  tVertical: 8,
  kick: 3.335, // solved with A and B
  kickDuration: 10,
  A: 0.3175, // solved by solveAscent (ascending-insertion branch)
  B: 0.0002289,
  gLimit: 3.25, // ASSUMPTION: from the reported ~3.25 g peak
  targetApogee: 1_806_000, // 975 nmi
  targetPerigee: 29_600, // 16 nmi
  reserve: 10_000, // ASSUMPTION: unusable residuals plus margin; sets the mass, hence the g, at MECO
  targetApogeeTime: 3093, // T+51:33, middle of the perigee raise burn (07:40:40-07:41:02), done at apogee
  liftoff: S.LIFTOFF_UTC,
};

export interface Sample {
  t: number;
  r: V3;
  v: V3;
  alt: number; // m
  speed: number; // inertial, m/s
  speedRel: number; // relative to the ground/air, m/s
  mach: number;
  q: number; // dynamic pressure, Pa
  accel: number; // sensed (thrust and drag) acceleration, g
  mass: number;
  throttle: number; // RS-25 level as a percent of rated power (109 at full)
  fpa: number; // flight path angle, deg
}

export interface FlightEvent {
  t: number;
  key: 'liftoff' | 'maxq' | 'srbsep' | 'fairings' | 'las' | 'meco' | 'coresep';
}

export interface AscentResult {
  samples: Sample[];
  events: FlightEvent[];
  meco: { t: number; r: V3; v: V3; mass: number; coreProp: number; apogee: number; perigee: number; inclination: number; speedRel: number; alt: number } | null;
  maxQ: { t: number; q: number };
  peakAccel: number; // g
  /** State at core separation, for the upper stage (phase 3). */
  final: { t: number; r: V3; v: V3; mass: number };
}

const upperMass = (t: number) => S.LVSA + S.ICPS_GROSS + S.OSA + S.ORION_GROSS - (t >= S.T_FAIRINGS ? S.SM_FAIRINGS : 0) - (t >= S.T_LAS ? S.LAS : 0);
const fixedMass = (t: number) => (t < S.SRB_SEP ? 2 * S.SRB_EMPTY : 0) + S.CORE_DRY + upperMass(t);

/** Launch state in ECI: on the pad, riding with the Earth. */
export function padState(liftoff: Date): { r: V3; v: V3 } {
  const theta = gmst(julian(liftoff));
  const r = ecefToEci(ecef(S.PAD.lat * DEG, S.PAD.lon * DEG, 0), theta);
  return { r, v: earthSpin(r) };
}

function localFrame(r: V3) {
  const up = unit(r);
  const east = unit(cross([0, 0, 1], up));
  const north = cross(up, east);
  return { up, east, north };
}

interface Forces {
  thrust: number;
  drag: number;
  throttle: number;
  mach: number;
  q: number;
}

export function simulateAscent(p: AscentParams, opts: { dt?: number; record?: boolean } = {}): AscentResult {
  const dt = opts.dt ?? 0.1;
  const record = opts.record ?? true;
  const pad = padState(p.liftoff);
  const { up: up0, east: e0, north: n0 } = localFrame(pad.r);
  const azDir = add(scale(n0, Math.cos(p.azimuth * DEG)), scale(e0, Math.sin(p.azimuth * DEG)));
  let mecoT = Infinity;

  const steer = (t: number, r: V3, v: V3): V3 => {
    if (t < p.tVertical) return up0;
    if (t < p.tVertical + p.kickDuration) {
      const a = p.kick * DEG * ((t - p.tVertical) / p.kickDuration);
      return add(scale(up0, Math.cos(a)), scale(azDir, Math.sin(a)));
    }
    const vr = relativeVelocity(r, v);
    if (t < S.SRB_SEP) return unit(vr);
    // Linear tangent in the plane of motion: pitch above the local horizontal, towards the inertial velocity.
    const up = unit(r);
    const horiz = unit(addScaled(v, up, -dot(v, up)));
    const pitch = Math.atan(p.A - p.B * (t - S.SRB_SEP));
    return add(scale(horiz, Math.cos(pitch)), scale(up, Math.sin(pitch)));
  };

  const forces = (t: number, r: V3, v: V3, m: number, coreProp: number): Forces => {
    const air = atmosphere(altitude(r));
    const vr = relativeVelocity(r, v);
    const vrn = norm(vr);
    const mach = vrn / air.a;
    const q = 0.5 * air.rho * vrn * vrn;
    let thrust = 0;
    let throttle = 0;
    if (t < mecoT) {
      // Core: full power unless the stack would exceed the acceleration limit (only once the boosters are gone).
      const full = S.RS25_COUNT * S.RS25_F_VAC;
      const back = S.RS25_COUNT * S.RS25_EXIT_AREA * air.p;
      throttle = 1;
      if (t >= S.SRB_SEP) throttle = Math.min(1, Math.max(S.RS25_MIN_THROTTLE, (p.gLimit * G0 * m + back) / full));
      thrust += Math.max(0, throttle * full - back);
      if (t < S.SRB_SEP) thrust += 2 * Math.max(0, S.srbThrustVac(t) - S.SRB_EXIT_AREA * air.p);
    }
    void coreProp;
    const drag = q * S.dragCoefficient(mach) * (t < S.SRB_SEP ? S.AREA_STACK : S.AREA_CORE);
    return { thrust, drag, throttle, mach, q };
  };

  const deriv = (t: number, y: number[]): number[] => {
    const r: V3 = [y[0], y[1], y[2]];
    const v: V3 = [y[3], y[4], y[5]];
    const m = fixedMass(t) + Math.max(0, y[6]) + y[7];
    const f = forces(t, r, v, m, y[7]);
    const g = earthGravity(r);
    const dir = steer(t, r, v);
    const vr = relativeVelocity(r, v);
    const vrn = norm(vr);
    const a = addScaled(addScaled(g, dir, f.thrust / m), vrn > 0 ? scale(vr, 1 / vrn) : [0, 0, 0], -f.drag / m);
    const srbFlow = t < S.SRB_SEP ? 2 * S.srbMassFlow(t) : 0;
    const coreFlow = t < mecoT ? (f.throttle * S.RS25_COUNT * S.RS25_F_VAC) / (S.RS25_ISP_VAC * G0) : 0;
    return [v[0], v[1], v[2], a[0], a[1], a[2], -srbFlow, -coreFlow];
  };

  let t = 0;
  let y = [...pad.r, ...pad.v, 2 * S.SRB_PROP, S.CORE_PROP_LOADED - S.CORE_PROP_PAD];
  const samples: Sample[] = [];
  const events: FlightEvent[] = [{ t: 0, key: 'liftoff' }, { t: S.SRB_SEP, key: 'srbsep' }, { t: S.T_FAIRINGS, key: 'fairings' }, { t: S.T_LAS, key: 'las' }];
  let maxQ = { t: 0, q: 0 };
  let peakAccel = 0;
  let meco: AscentResult['meco'] = null;
  let nextSample = 0;

  const sample = (t: number, y: number[]) => {
    const r: V3 = [y[0], y[1], y[2]];
    const v: V3 = [y[3], y[4], y[5]];
    const m = fixedMass(t) + Math.max(0, y[6]) + y[7];
    const f = forces(t, r, v, m, y[7]);
    const accel = Math.abs(f.thrust - f.drag) / m / G0;
    if (f.q > maxQ.q) maxQ = { t, q: f.q };
    if (accel > peakAccel && t > 1) peakAccel = accel;
    if (record && t >= nextSample) {
      nextSample += 1;
      samples.push({
        t, r, v, alt: altitude(r), speed: norm(v), speedRel: norm(relativeVelocity(r, v)), mach: f.mach, q: f.q, accel, mass: m,
        throttle: f.throttle * 109, fpa: flightPathAngle(r, relativeVelocity(r, v)) / DEG,
      });
    }
  };

  const tEnd = 700;
  sample(0, y);
  while (t < tEnd) {
    const yn = rk4(deriv, t, y, dt);
    const tn = t + dt;
    if (!meco) {
      const el = elements([yn[0], yn[1], yn[2]], [yn[3], yn[4], yn[5]]);
      if (el.apogee >= p.targetApogee && tn > S.SRB_SEP) {
        // Interpolate the crossing inside the step.
        const el0 = elements([y[0], y[1], y[2]], [y[3], y[4], y[5]]);
        const k = Math.min(1, Math.max(0, (p.targetApogee - el0.apogee) / (el.apogee - el0.apogee)));
        const ym = y.map((v, i) => v + (yn[i] - v) * k);
        const tm = t + dt * k;
        const r: V3 = [ym[0], ym[1], ym[2]];
        const v: V3 = [ym[3], ym[4], ym[5]];
        const e = elements(r, v);
        const m = fixedMass(tm) + Math.max(0, ym[6]) + ym[7];
        mecoT = tm;
        meco = { t: tm, r, v, mass: m, coreProp: ym[7], apogee: e.apogee, perigee: e.perigee, inclination: e.i / DEG, speedRel: norm(relativeVelocity(r, v)), alt: altitude(r) };
        events.push({ t: tm, key: 'meco' }, { t: tm + S.CORE_SEP_DELAY, key: 'coresep' });
        sample(tm, ym);
        t = tm;
        y = ym;
        continue;
      }
    }
    t = tn;
    y = yn;
    sample(t, y);
    if (meco && t >= meco.t + S.CORE_SEP_DELAY) break;
    if (!meco && y[7] < -200_000) break; // far past depletion: this guess cannot reach orbit
  }
  events.push({ t: maxQ.t, key: 'maxq' });
  events.sort((a, b) => a.t - b.t);
  const r: V3 = [y[0], y[1], y[2]];
  const v: V3 = [y[3], y[4], y[5]];
  // Mass handed to the upper stage: ICPS, OSA and Orion (the core and LVSA stay behind).
  const upper = S.ICPS_GROSS + S.OSA + S.ORION_GROSS - S.SM_FAIRINGS - S.LAS;
  return { samples, events, meco, maxQ, peakAccel, final: { t, r, v, mass: upper } };
}

/**
 * Solve the guidance so MECO lands on the insertion orbit's perigee (the apogee is the cutoff condition), with the
 * set propellant reserve, and at the point of the orbit from which the apogee comes at the time Artemis I raised its
 * perigee there (T+51:33). Unknowns: the linear-tangent coefficients A and B and the pitch-over angle.
 */
export function solveAscent(p0: AscentParams = DEFAULT_ASCENT, iterations = 30): { params: AscentParams; result: AscentResult; converged: boolean } {
  const withX = (x: number[]): AscentParams => ({ ...p0, A: x[0], B: x[1], kick: x[2] });
  const residual = (x: number[]) => {
    const q = withX(x);
    const res = simulateAscent(q, { record: false, dt: 0.2 });
    if (!res.meco) {
      const el = elements(res.final.r, res.final.v);
      return [(el.perigee - q.targetPerigee) / 1000, (el.apogee - q.targetApogee) / 1000, 100];
    }
    const apoT = res.meco.t + timeToApogee(res.meco.r, res.meco.v);
    return [(res.meco.perigee - q.targetPerigee) / 1000, (res.meco.coreProp - q.reserve) / 1000, (apoT - q.targetApogeeTime) / 10];
  };
  const sol = newton(residual, [p0.A, p0.B, p0.kick], { steps: [0.002, 0.00001, 0.02], maxStep: [0.3, 0.003, 1], tol: [0.5, 0.05, 1], iterations });
  const params = withX(sol.x);
  return { params, result: simulateAscent(params), converged: sol.converged };
}
