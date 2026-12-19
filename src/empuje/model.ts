// Empuje: launch a rocket from the ground and see where its Δv goes.
//
// Physics (planar, in Earth's equatorial plane, launching east): inverse-square gravity, the U.S. Standard Atmosphere
// 1976, drag on the velocity relative to the turning air, thrust that drops with outside pressure, mass flow T/vₑ.
// Integrated with RK4. The same air and gravity models as Vuelo, which reproduces Artemis I.
//
// The Δv account is exact, not estimated. Projecting Newton's law on the velocity direction gives
//   dv/dt = (T/m)·cos α − D/m − g·sin γ
// (α: angle between thrust and velocity, γ: climb angle), so over the flight
//   ∫T/m dt  =  Δv(speed)  +  ∫(T/m)(1 − cos α) dt  +  ∫D/m dt  +  ∫g·sin γ dt
//   what the engines give = speed gained + steering + drag + gravity,
// and ∫T/m dt is exactly vₑ·ln(m₀/m_f) summed over stages: the rocket equation.

import { atmosphere } from '../vuelo/atmosphere.ts';
import { G0, MU_EARTH, OMEGA_EARTH, P0, R_EARTH } from '../vuelo/consts.ts';
import type { Source } from './sources.ts';

export type Target = 'orbit' | 'escape';

export interface Design {
  source: Source;
  ve: number; // m/s, may differ from the source's to explore
  specificPower: number; // W/kg
  liftoffMass: number; // kg
  thrustToWeight: number; // at liftoff, sea level
  payload: number; // kg
  stages: 1 | 2;
  upperShare: number; // two stages: upper stage + payload as a share of liftoff mass
  kick: number; // deg: pitch-over at the start of the gravity turn
  target: Target;
  orbitAltitude: number; // m
  latitude: number; // deg, sets the Earth's rotation bonus
}

export const DEFAULT_DESIGN = (source: Source): Design => ({
  source,
  ve: source.ve,
  specificPower: source.specificPower,
  liftoffMass: 500_000,
  thrustToWeight: 1.4,
  payload: 10_000,
  stages: 2,
  upperShare: 0.25,
  kick: 3,
  target: 'orbit',
  orbitAltitude: 200_000,
  latitude: 28.5,
});

interface Stage {
  engine: number;
  tanks: number;
  prop: number;
  thrustVac: number;
  seaLevel: number;
}

export interface Built {
  ok: boolean;
  why?: 'engineTooHeavy' | 'noPropellant';
  stages: Stage[];
  dryTotal: number;
}

/** Size the stages. Engines from the jet power they must make; tanks from the propellant they hold. */
export function build(d: Design): Built {
  const tw = (thrust: number, ve: number) => (0.5 * thrust * ve) / d.specificPower; // engine mass for a thrust
  const k = d.source.seaLevel;
  const stages: Stage[] = [];
  if (d.stages === 1) {
    const thrustVac = (d.thrustToWeight * d.liftoffMass * G0) / Math.max(k, 0.05);
    const engine = tw(thrustVac, d.ve);
    const prop = (d.liftoffMass - d.payload - engine) / (1 + d.source.tanks);
    stages.push({ engine, tanks: d.source.tanks * prop, prop, thrustVac, seaLevel: k });
  } else {
    const upper = d.upperShare * d.liftoffMass;
    // Upper stage: thrust for 0.9 g at ignition (a typical upper-stage choice), in vacuum.
    const t2 = 0.9 * upper * G0;
    const e2 = tw(t2, d.ve);
    const p2 = (upper - d.payload - e2) / (1 + d.source.tanks);
    const t1 = (d.thrustToWeight * d.liftoffMass * G0) / Math.max(k, 0.05);
    const e1 = tw(t1, d.ve);
    const p1 = (d.liftoffMass - upper - e1) / (1 + d.source.tanks);
    stages.push({ engine: e1, tanks: d.source.tanks * p1, prop: p1, thrustVac: t1, seaLevel: k });
    stages.push({ engine: e2, tanks: d.source.tanks * p2, prop: p2, thrustVac: t2, seaLevel: k });
  }
  const dryTotal = stages.reduce((s, x) => s + x.engine + x.tanks, 0);
  // Mass each stage had for engine + tanks + propellant; if the engine alone does not fit, the source cannot make this
  // thrust on this rocket; if it fits but leaves no room for propellant, the payload is too heavy.
  const room = d.stages === 1 ? [d.liftoffMass - d.payload] : [d.liftoffMass * (1 - d.upperShare), d.upperShare * d.liftoffMass - d.payload];
  for (let i = 0; i < stages.length; i++) {
    if (stages[i].engine >= room[i]) return { ok: false, why: 'engineTooHeavy', stages, dryTotal };
    if (stages[i].prop <= 0) return { ok: false, why: 'noPropellant', stages, dryTotal };
  }
  return { ok: true, stages, dryTotal };
}

export interface Sample {
  t: number;
  x: number; // m, from Earth's centre (launch site at 0, R)
  y: number;
  alt: number;
  speed: number; // inertial
  accel: number; // g, thrust and drag
  q: number; // Pa
  mass: number;
  stage: number; // 0 or 1, or -1 coasting
}

export type Outcome = 'orbit' | 'escape' | 'noLiftoff' | 'engineTooHeavy' | 'noPropellant' | 'crashed' | 'outOfPropellant' | 'timeout';

export interface Flight {
  outcome: Outcome;
  success: boolean;
  samples: Sample[];
  time: number; // s to success (or end)
  deltaV: {
    rocket: number; // Σ vₑ·ln(m₀/m_f): what the propellant burnt could give
    engines: number; // ∫T/m dt (equals rocket, up to the integration error)
    speedGained: number;
    gravity: number;
    drag: number;
    steering: number;
    rotation: number; // speed given by the turning Earth at liftoff
  };
  final: { apoapsis: number; periapsis: number; energy: number; speed: number };
  built: Built;
  liftoffTW: number;
}

const orbitOf = (x: number, y: number, vx: number, vy: number) => {
  const r = Math.hypot(x, y);
  const v2 = vx * vx + vy * vy;
  const energy = v2 / 2 - MU_EARTH / r;
  const h = x * vy - y * vx;
  const a = -MU_EARTH / (2 * energy);
  const e = Math.sqrt(Math.max(0, 1 + (2 * energy * h * h) / (MU_EARTH * MU_EARTH)));
  return { energy, apoapsis: energy < 0 ? a * (1 + e) - R_EARTH : Infinity, periapsis: (energy < 0 ? a * (1 - e) : (h * h) / MU_EARTH / (1 + e)) - R_EARTH };
};

/** Fly a design. `record` keeps samples every couple of seconds for drawing. */
export function fly(d: Design, opts: { record?: boolean } = {}): Flight {
  const built = build(d);
  const empty: Flight['deltaV'] = { rocket: 0, engines: 0, speedGained: 0, gravity: 0, drag: 0, steering: 0, rotation: 0 };
  const omega = OMEGA_EARTH * Math.cos((d.latitude * Math.PI) / 180); // eastward ground speed fraction at that latitude
  const liftoffTW = built.ok ? (built.stages[0].thrustVac * d.source.seaLevel) / (d.liftoffMass * G0) : 0;
  if (!built.ok) return { outcome: built.why!, success: false, samples: [], time: 0, deltaV: empty, final: { apoapsis: 0, periapsis: -R_EARTH, energy: -Infinity, speed: 0 }, built, liftoffTW };
  if (liftoffTW <= 1) return { outcome: 'noLiftoff', success: false, samples: [], time: 0, deltaV: empty, final: { apoapsis: 0, periapsis: -R_EARTH, energy: -Infinity, speed: 0 }, built, liftoffTW };

  const R = R_EARTH;
  // State: x, y, vx, vy, m. Launch from (0, R) riding the Earth eastward (+x).
  let x = 0, y = R, vx = omega * R, vy = 0;
  let stage = 0;
  let propLeft = built.stages[0].prop;
  let m = d.liftoffMass;
  const dv = { ...empty, rotation: omega * R };
  const samples: Sample[] = [];
  let t = 0;
  let nextSample = 0;
  // Guidance: vertical rise, a pitch-over of `kick` degrees for 10 s, then a gravity turn (thrust along the air-relative
  // velocity, so no angle of attack) while the air matters; above it, a pitch chosen to arrive at the target altitude
  // with no vertical speed (critically damped, gravity and centrifugal terms compensated), burning until the orbit's low
  // point is up there, or for escape until the orbital energy reaches zero.
  let phase: 'rise' | 'kick' | 'turn' | 'vacuum' = 'rise';
  let kickEnd = 0;
  let outcome: Outcome | null = null;
  const startSpeed = Math.hypot(vx, vy);
  const isp = d.ve;

  const forces = (px: number, py: number, pvx: number, pvy: number, mass: number, burning: boolean) => {
    const r = Math.hypot(px, py);
    const ux = px / r, uy = py / r; // up
    const ex = uy, ey = -ux; // east (direction of the launch)
    const alt = r - R;
    const air = atmosphere(alt);
    // Air turns with the Earth (rigid rotation in this plane).
    const wx = omega * py, wy = -omega * px;
    const rvx = pvx - wx, rvy = pvy - wy;
    const vrel = Math.hypot(rvx, rvy);
    const cdA = 0.3 * Math.PI * 2.5 * 2.5 * Math.sqrt(mass / d.liftoffMass); // ASSUMPTION: drag area shrinks with the stack
    const drag = 0.5 * air.rho * vrel * vrel * cdA;
    let thrust = 0, tx = 0, ty = 0;
    if (burning) {
      const st = built.stages[stage];
      thrust = Math.max(0, st.thrustVac * (1 - (1 - st.seaLevel) * (air.p / P0)));
      let dirx = ux, diry = uy;
      if (phase === 'kick') {
        const a = (d.kick * Math.PI) / 180;
        dirx = ux * Math.cos(a) + ex * Math.sin(a);
        diry = uy * Math.cos(a) + ey * Math.sin(a);
      } else if (phase === 'turn' && vrel > 1) {
        dirx = rvx / vrel;
        diry = rvy / vrel;
      } else if (phase === 'vacuum') {
        const g = MU_EARTH / (r * r);
        const vr = pvx * ux + pvy * uy;
        const vh = pvx * ex + pvy * ey;
        const tau = 60;
        const target = d.target === 'escape' ? Math.max(alt, d.orbitAltitude) : d.orbitAltitude;
        const want = (target - alt) / (tau * tau) - (2 * vr) / tau + g - (vh * vh) / r; // radial acceleration to ask of the engine
        const aT = thrust / mass;
        const sinP = Math.max(-1, Math.min(1, aT > 0 ? want / aT : 1));
        const cosP = Math.sqrt(1 - sinP * sinP) * Math.sign(vh || 1);
        dirx = ex * cosP + ux * sinP;
        diry = ey * cosP + uy * sinP;
      }
      tx = dirx;
      ty = diry;
    }
    const g = MU_EARTH / (r * r);
    return { ux, uy, thrust, tx, ty, drag, rvx, rvy, vrel, g, q: 0.5 * air.rho * vrel * vrel, alt };
  };

  const deriv = (s: number[], burning: boolean) => {
    const [px, py, pvx, pvy, mass] = s;
    const f = forces(px, py, pvx, pvy, mass, burning);
    const ax = -f.g * f.ux + (f.thrust * f.tx) / mass - (f.vrel > 0 ? (f.drag * f.rvx) / f.vrel / mass : 0);
    const ay = -f.g * f.uy + (f.thrust * f.ty) / mass - (f.vrel > 0 ? (f.drag * f.rvy) / f.vrel / mass : 0);
    return [pvx, pvy, ax, ay, burning ? -f.thrust / isp : 0];
  };

  const step = (s: number[], h: number, burning: boolean) => {
    const k1 = deriv(s, burning);
    const k2 = deriv(s.map((v, i) => v + (h / 2) * k1[i]), burning);
    const k3 = deriv(s.map((v, i) => v + (h / 2) * k2[i]), burning);
    const k4 = deriv(s.map((v, i) => v + h * k3[i]), burning);
    return s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  };

  const maxTime = 3 * 3600;
  while (t < maxTime) {
    const burning = propLeft > 0;
    const h = burning ? 0.25 : 2;
    {
      // Phase changes are taken between steps.
      const r = Math.hypot(x, y), alt0 = r - R;
      const vrel0 = Math.hypot(vx - omega * y, vy + omega * x);
      // Climb angle against the air: at liftoff the inertial velocity is the ground's, flat.
      const fpa = Math.asin(Math.max(-1, Math.min(1, (x * (vx - omega * y) + y * (vy + omega * x)) / (r * vrel0 || 1))));
      const q0 = 0.5 * atmosphere(alt0).rho * vrel0 * vrel0;
      if (phase === 'rise' && vrel0 > 60) (phase = 'kick'), (kickEnd = t + 10);
      else if (phase === 'kick' && t >= kickEnd) phase = 'turn';
      else if (phase === 'turn' && ((alt0 > 20_000 && q0 < 1_000) || fpa < (5 * Math.PI) / 180)) phase = 'vacuum';
    }
    const f = forces(x, y, vx, vy, m, burning);
    // Δv bookkeeping over this step (rectangle rule, fine at 0.25 s).
    if (burning) {
      const v = Math.hypot(vx, vy);
      const cosA = v > 1 ? (f.tx * vx + f.ty * vy) / v : 1;
      const aT = f.thrust / m;
      dv.engines += aT * h;
      dv.steering += aT * (1 - cosA) * h;
    }
    {
      const v = Math.hypot(vx, vy);
      if (v > 1) {
        const sinG = (vx * f.ux + vy * f.uy) / v;
        dv.gravity += f.g * sinG * h;
        dv.drag += (f.drag / m) * (Math.abs((f.rvx * vx + f.rvy * vy) / (f.vrel * v || 1))) * h;
      }
    }
    const next = step([x, y, vx, vy, m], h, burning);
    const burnt = m - next[4];
    [x, y, vx, vy, m] = next;
    t += h;
    if (burning) {
      dv.rocket += isp * Math.log((m + burnt) / m);
      propLeft -= burnt;
      if (propLeft <= 0) {
        // Stage done: drop it if there is another.
        if (stage + 1 < built.stages.length) {
          const st = built.stages[stage];
          m -= st.engine + st.tanks;
          stage += 1;
          propLeft = built.stages[stage].prop;
        }
      }
    }
    const alt = Math.hypot(x, y) - R;
    if (opts.record && t >= nextSample) {
      samples.push({ t, x, y, alt, speed: Math.hypot(vx, vy), accel: Math.abs(f.thrust - f.drag) / m / G0, q: f.q, mass: m, stage: burning ? stage : -1 });
      nextSample = t + (burning ? 2 : 20);
    }
    if (alt < -10 && t > 5) {
      outcome = 'crashed';
      break;
    }
    const o = orbitOf(x, y, vx, vy);
    if (d.target === 'escape' ? o.energy >= 0 : o.periapsis >= d.orbitAltitude - 10_000) {
      outcome = d.target;
      break;
    }
    if (propLeft <= 0 && stage + 1 >= built.stages.length) {
      outcome = 'outOfPropellant';
      break;
    }
  }
  if (!outcome) outcome = 'timeout';
  const o = orbitOf(x, y, vx, vy);
  dv.speedGained = Math.hypot(vx, vy) - startSpeed;
  return {
    outcome,
    success: outcome === 'orbit' || outcome === 'escape',
    samples,
    time: t,
    deltaV: dv,
    final: { apoapsis: o.apoapsis, periapsis: o.periapsis, energy: o.energy, speed: Math.hypot(vx, vy) },
    built,
    liftoffTW,
  };
}

/** Heaviest payload that still reaches the target (kg, to 0.1 % of liftoff mass), or 0. */
export function maxPayload(d: Design): { payload: number; flight: Flight | null } {
  let lo = 0, hi = 0.4 * d.liftoffMass;
  let best: Flight | null = null;
  const zero = fly({ ...d, payload: 0 });
  if (!zero.success) return { payload: 0, flight: null };
  best = zero;
  while (hi - lo > d.liftoffMass * 0.001) {
    const mid = (lo + hi) / 2;
    const f = fly({ ...d, payload: mid });
    if (f.success) {
      lo = mid;
      best = f;
    } else hi = mid;
  }
  return { payload: lo, flight: best };
}

export type SweepKey = 've' | 'specificPower' | 'thrustToWeight' | 'kick';

/** Points of a sweep: log-spaced for exhaust speed and specific power, linear otherwise. */
export function sweepValues(key: SweepKey, n = 24): number[] {
  const range: Record<SweepKey, [number, number, boolean]> = {
    ve: [1_500, 60_000, true],
    specificPower: [10, 30e6, true],
    thrustToWeight: [1.05, 4, false],
    kick: [0.5, 12, false],
  };
  const [a, b, log] = range[key];
  return Array.from({ length: n }, (_, i) => (log ? a * Math.pow(b / a, i / (n - 1)) : a + ((b - a) * i) / (n - 1)));
}
