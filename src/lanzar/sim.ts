// The launch game's physics: one rocket flown live from a pad on the turning Earth. Newton's second law in an
// Earth-centred inertial frame with the same pieces as the Artemis I model: gravity with Earth's flattening (J2) and
// the Moon's pull, the U.S. Standard Atmosphere 1976, Mach-dependent drag on the air turning with the Earth, thrust
// that drops with outside pressure, and mass that falls as propellant leaves (Tsiolkovsky). Fourth-order Runge–Kutta.

import { DEG, G0, MU_EARTH, MU_MOON, OMEGA_EARTH, R_EARTH, R_MOON } from '../vuelo/consts.ts';
import { atmosphere } from '../vuelo/atmosphere.ts';
import { earthGravity, thirdBody } from '../vuelo/gravity.ts';
import { altitude, ecef, ecefToEci, elements, gmst, julian, relativeVelocity } from '../vuelo/frames.ts';
import { moonPosition } from '../vuelo/ephem.ts';
import { dragCoefficient } from '../vuelo/sls.ts';
import { add, addScaled, cross, dot, norm, scale, sub, unit, type V3 } from '../vuelo/vec.ts';
import { flowOf, idealDeltaV, thrustOf, type Rocket } from './rockets.ts';
import { doseAt, fixed, type Dose } from './radiation.ts';

export interface Site {
  lat: number; // degrees
  lon: number;
}

export interface Setup {
  rocket: Rocket;
  payload: number; // kg
  site: Site;
  azimuth: number; // degrees from north, clockwise
  epoch: number; // UTC ms at ignition
}

export type EndKind = 'crash' | 'breakup' | 'moonCrash';
export type EventKey =
  | 'ignition' | 'liftoff' | 'maxq' | 'stage' | 'burnout' | 'shroud' | 'space' | 'orbit' | 'escape' | 'moon' | 'crash'
  | 'breakup' | 'moonCrash' | 'cutoff' | 'relight' | 'saa' | 'innerBelt' | 'outerBelt' | 'beltsOut';
export interface FlightEvent {
  t: number;
  key: EventKey;
  value?: number;
  name?: string;
}

/** Breakup when dynamic pressure × angle of attack passes this (Pa·deg): turning hard in thick fast air. */
export const Q_ALPHA_LIMIT = 150_000;
/** Where the predicted path and the success check measure the Moon from. */
export const MOON_GOAL = 10_000_000; // m above the lunar surface

// ---------- the Moon, sampled every 10 minutes and interpolated (error about 100 m) ----------

const MOON_STEP = 600;
export class MoonTrack {
  private cache = new Map<number, V3>();
  private epoch: number;
  constructor(epoch: number) {
    this.epoch = epoch;
  }
  private sample(i: number): V3 {
    let p = this.cache.get(i);
    if (!p) {
      p = moonPosition(julian(new Date(this.epoch + i * MOON_STEP * 1000)));
      if (this.cache.size > 4000) this.cache.clear();
      this.cache.set(i, p);
    }
    return p;
  }
  at(t: number): V3 {
    const i = Math.floor(t / MOON_STEP);
    const k = t / MOON_STEP - i;
    const a = this.sample(i), b = this.sample(i + 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
}

/** Earth's rotation angle (Greenwich sidereal time, rad) t seconds after the epoch. */
export const spinAngle = (epoch: number, t: number) => gmst(julian(new Date(epoch + t * 1000)));

/** Local east and north at an inertial position. */
export function localAxes(r: V3) {
  const up = unit(r);
  const east = unit(cross([0, 0, 1], up));
  const north = cross(up, east);
  return { up, east, north };
}

/** Inclination of the orbit a launch due along this azimuth starts in, from spherical trigonometry: cos i = cos φ sin A. */
export const inclinationFor = (lat: number, azimuth: number) => Math.acos(Math.min(1, Math.abs(Math.cos(lat * DEG) * Math.sin(azimuth * DEG)))) / DEG;

/** Pad position at t seconds after the epoch, inertial. */
export function padPosition(site: Site, epoch: number, t: number): V3 {
  return ecefToEci(ecef(site.lat * DEG, site.lon * DEG, 0), spinAngle(epoch, t));
}

/** Normal of the plane a launch along `azimuth` from r starts in. */
function planeNormal(r: V3, azimuth: number): V3 {
  const { up, east, north } = localAxes(r);
  const heading = add(scale(east, Math.sin(azimuth * DEG)), scale(north, Math.cos(azimuth * DEG)));
  return unit(cross(up, heading));
}

const circle = (d: number) => (Math.PI * d * d) / 4;

/**
 * The velocity "follow velocity" points along: over the ground low down, where the air is, and inertial higher up,
 * blended between 30 and 60 km so the nose does not jump.
 */
export function velocityReference(r: V3, v: V3): V3 {
  const z = altitude(r);
  const k = Math.max(0, Math.min(1, (z - 30_000) / 30_000));
  const w = k * k * (3 - 2 * k);
  const vr = relativeVelocity(r, v);
  return [vr[0] + (v[0] - vr[0]) * w, vr[1] + (v[1] - vr[1]) * w, vr[2] + (v[2] - vr[2]) * w];
}

/** The pitch the game suggests at each height: vertical off the pad, then a steady lean to horizontal at 150 km. */
export function guidePitch(alt: number): number {
  if (alt < 800) return 90;
  return 90 * (1 - Math.sqrt(Math.min(1, alt / 150_000)));
}

export class Flight {
  r: V3;
  v: V3;
  t = 0;
  stage = 0;
  fuel: number[];
  burned: number[]; // seconds each stage has been burning (the boosters' thrust curve runs on it)
  throttle = 1;
  pitch = 90; // degrees above the local horizon, in the reference plane
  prograde = false;
  shroud = true;
  ignited = false;
  released = false;
  end: { kind: EndKind; t: number; speed: number } | null = null;
  events: FlightEvent[] = [];
  /** Normal of the plane pitch is measured in: the launch plane, then the current orbit at each new burn. */
  n0: V3;
  moon: MoonTrack;
  // Readouts from the last step.
  q = 0;
  mach = 0;
  alpha = 0; // degrees between the nose and the oncoming air
  accel = 0; // m/s², non-gravitational (what the crew feels)
  thrust = 0;
  maxQ = 0;
  maxQT = 0;
  maxG = 0;
  minMoon = Infinity; // closest distance to the Moon's surface so far, m
  minMoonT = 0;
  /** Radiation where the rocket is now, and the crew's dose so far (mSv): all of it, and the belts' share. */
  rad: Dose | null = null;
  dose = 0;
  beltDose = 0;
  private wasThrusting = false;
  /** Height of the pad in the altitude model (a few metres off zero on the ellipsoid): the ground for the crash check. */
  private ground = 0;
  private flagged = new Set<EventKey>();

  setup: Setup;

  constructor(setup: Setup) {
    this.setup = setup;
    const { rocket, site, epoch } = setup;
    this.r = padPosition(site, epoch, 0);
    this.v = [-OMEGA_EARTH * this.r[1], OMEGA_EARTH * this.r[0], 0];
    this.fuel = rocket.stages.map((s) => s.prop);
    this.burned = rocket.stages.map(() => 0);
    this.n0 = planeNormal(this.r, setup.azimuth);
    this.ground = altitude(this.r);
    this.moon = new MoonTrack(epoch);
  }

  get rocket() {
    return this.setup.rocket;
  }

  mass(): number {
    let m = this.setup.payload + (this.shroud ? this.rocket.shroud : 0);
    for (let i = this.stage; i < this.rocket.stages.length; i++) m += this.rocket.stages[i].dry + this.fuel[i];
    return m;
  }

  /** Stages whose engines are lit at the current throttle: the active one, and the core beside boosters. */
  running(): number[] {
    if (!this.ignited || this.end) return [];
    const st = this.rocket.stages;
    const out: number[] = [];
    const i = this.stage;
    if (i >= st.length) return out;
    if (st[i].solid ? this.fuel[i] > 0 : this.fuel[i] > 0 && this.throttle > 0) out.push(i);
    if (st[i].parallel && i + 1 < st.length && this.fuel[i + 1] > 0 && this.throttle > 0) out.push(i + 1);
    return out;
  }

  /** Throttle a liquid engine actually runs at: zero, or between its lowest setting and full. */
  level(i: number): number {
    const s = this.rocket.stages[i];
    if (s.solid) return 1;
    if (this.throttle <= 0) return 0;
    return Math.max(this.throttle, s.minThrottle);
  }

  area(): number {
    if (this.stage === 0) return this.rocket.area;
    let d = this.rocket.payload.diameter;
    for (let i = this.stage; i < this.rocket.stages.length; i++) d = Math.max(d, this.rocket.stages[i].look.diameter);
    return circle(d);
  }

  altitude(): number {
    return altitude(this.r);
  }

  /** Thrust direction for a state, unit vector. */
  direction(r: V3, v: V3): V3 {
    const up = unit(r);
    if (this.prograde && this.released) {
      const ref = velocityReference(r, v);
      if (this.ascending()) {
        // On the way up, "follow velocity" is the gravity turn the guide flies: hugging the velocity in the thick
        // air (never past half the q·α limit), then shaping the climb so it levels off in orbit.
        const g = this.guide() * DEG;
        const hh = unit(cross(this.n0, up));
        return add(scale(hh, Math.cos(g)), scale(up, Math.sin(g)));
      }
      if (norm(ref) > 30) return unit(ref);
    }
    const h = unit(cross(this.n0, up));
    const p = this.pitch * DEG;
    return add(scale(h, Math.cos(p)), scale(up, Math.sin(p)));
  }

  /** Still climbing out to orbit under power: below 200 km, the perigee not yet out of the air. */
  ascending(): boolean {
    if (!this.released || this.throttle === 0 || this.altitude() > 200_000) return false;
    const el = elements(this.r, this.v);
    return el.perigee < 140_000 && el.energy < 0;
  }

  /**
   * The pitch the game suggests now: the height law, kept close to the velocity while the air pushes hard, so that
   * following it never breaks the rocket (at most half the q·α limit). That closeness is the gravity turn.
   */
  guide(): number {
    const z = this.altitude();
    let base = guidePitch(z);
    if (!this.released) return base;
    const up0 = unit(this.r);
    const el = elements(this.r, this.v);
    if (z > 35_000 && el.perigee < 140_000 && el.energy < 0) {
      // Above the thick air: steer the climb so it levels off at about 185 km. The vertical speed wanted shrinks
      // with the height still to go; the nose lifts enough to get there against gravity less the centrifugal relief
      // of the horizontal speed.
      const rn = norm(this.r);
      const vz = dot(this.v, up0);
      const vh2 = Math.max(0, dot(this.v, this.v) - vz * vz);
      const g = MU_EARTH / (rn * rn) - vh2 / rn;
      const want = (185_000 - z) / 70;
      const az = (want - vz) / 25 + g;
      const thrust = this.thrust / this.mass();
      if (thrust > 0.5) base = Math.asin(Math.max(-0.35, Math.min(0.95, az / thrust))) / DEG;
    }
    const ref = velocityReference(this.r, this.v);
    if (norm(ref) < 50) return base;
    const up = unit(this.r);
    const h = unit(cross(this.n0, up));
    const gamma = Math.atan2(dot(ref, up), dot(ref, h)) / DEG;
    const dev = this.q > 1 ? Math.min(20, (0.5 * Q_ALPHA_LIMIT) / this.q) : 20;
    return Math.max(gamma - dev, Math.min(gamma + dev, base));
  }

  /** Pitch of the nose above the local horizon, degrees, whatever is steering it. */
  nosePitch(): number {
    const d = this.direction(this.r, this.v);
    return Math.asin(Math.max(-1, Math.min(1, dot(d, unit(this.r))))) / DEG;
  }

  private forces(t: number, r: V3, v: V3, mass: number, thrustN: number, dir: V3) {
    let a = earthGravity(r);
    a = add(a, thirdBody(r, this.moon.at(t), MU_MOON));
    const z = altitude(r);
    let drag = 0, q = 0, mach = 0;
    let vr: V3 = [0, 0, 0];
    if (z < 150_000) {
      const air = atmosphere(z);
      vr = relativeVelocity(r, v);
      const s = norm(vr);
      q = 0.5 * air.rho * s * s;
      mach = s / air.a;
      drag = q * dragCoefficient(mach) * this.area();
      if (s > 0) a = addScaled(a, vr, -drag / (mass * s));
    }
    if (thrustN > 0) a = addScaled(a, dir, thrustN / mass);
    return { a, q, mach, vr, drag };
  }

  /** Thrust now (N) given the outside pressure, and the mass flow of each running stage. */
  private engines(z: number) {
    const p = z < 150_000 ? atmosphere(z).p : 0;
    let thrust = 0;
    const flows: [number, number][] = [];
    for (const i of this.running()) {
      const s = this.rocket.stages[i];
      const lvl = this.level(i);
      const vac = thrustOf(s, this.burned[i]) * lvl;
      thrust += Math.max(0, vac - p * s.exitArea);
      flows.push([i, flowOf(s, this.burned[i]) * lvl]);
    }
    return { thrust, flows };
  }

  stepSize(): number {
    const z = this.altitude();
    if (!this.released || this.running().length || z < 140_000) return 0.05;
    const rn = norm(this.r), vn = norm(this.v);
    const m = this.moon.at(this.t);
    const dm = norm(sub(this.r, m));
    const vm = Math.max(1, norm(this.v) * 0.5);
    return Math.max(0.05, Math.min(300, 0.01 * Math.min(rn / vn, dm / vm), 0.01 * (z + 20_000) / Math.max(1, -dot(this.r, this.v) / rn)));
  }

  /** Advance sim time by dt seconds. Returns the number of steps taken. */
  advance(dt: number, maxSteps = 4000): number {
    let left = dt;
    let n = 0;
    while (left > 1e-9 && !this.end && n < maxSteps) {
      const h = Math.min(left, this.stepSize());
      this.step(h);
      left -= h;
      n++;
    }
    return n;
  }

  ignite() {
    if (this.ignited) return;
    this.ignited = true;
    this.log('ignition');
  }

  step(h: number) {
    if (this.end) return;
    const z0 = this.altitude();
    const { thrust, flows } = this.engines(z0);
    // A stage that empties within the step: shorten the step to the burnout.
    for (const [i, f] of flows) if (f > 0 && this.fuel[i] < f * h) h = Math.max(1e-4, this.fuel[i] / f);
    const mass = this.mass();
    this.thrust = thrust;
    const thrusting = thrust > 0;
    if (thrusting && !this.wasThrusting && this.released && z0 > 100_000) {
      // A new burn after a coast: pitch is measured in the plane of the orbit it starts from.
      this.n0 = unit(cross(this.r, this.v));
      this.log('relight');
    }
    if (!thrusting && this.wasThrusting && this.released) this.log('cutoff');
    this.wasThrusting = thrusting;

    if (!this.released) {
      // Held on the pad until the engines lift more than the weight.
      const g = MU_EARTH / (norm(this.r) ** 2);
      if (this.ignited && thrust > mass * g) {
        this.released = true;
        this.log('liftoff');
      } else {
        for (const [i, f] of flows) this.burn(i, f, h);
        this.t += h;
        this.r = padPosition(this.setup.site, this.setup.epoch, this.t);
        this.v = [-OMEGA_EARTH * this.r[1], OMEGA_EARTH * this.r[0], 0];
        return;
      }
    }

    // RK4 on position and velocity, thrust and mass held over the step (the mass changes by under 0.1 % in one).
    const t = this.t;
    const f = (tt: number, r: V3, v: V3) => this.forces(tt, r, v, mass, thrust, this.direction(r, v));
    const k1 = f(t, this.r, this.v);
    const k2 = f(t + h / 2, addScaled(this.r, this.v, h / 2), addScaled(this.v, k1.a, h / 2));
    const v2 = addScaled(this.v, k1.a, h / 2);
    const k3 = f(t + h / 2, addScaled(this.r, v2, h / 2), addScaled(this.v, k2.a, h / 2));
    const v3 = addScaled(this.v, k2.a, h / 2);
    const k4 = f(t + h, addScaled(this.r, v3, h), addScaled(this.v, k3.a, h));
    const v4 = addScaled(this.v, k3.a, h);
    this.r = addScaled(this.r, add(add(this.v, scale(add(v2, v3), 2)), v4), h / 6);
    this.v = addScaled(this.v, add(add(k1.a, scale(add(k2.a, k3.a), 2)), k4.a), h / 6);
    this.t += h;
    for (const [i, fl] of flows) this.burn(i, fl, h);

    // Readouts.
    this.q = k1.q;
    this.mach = k1.mach;
    const dir = this.direction(this.r, this.v);
    const vrn = norm(k1.vr);
    this.alpha = vrn > 30 && this.altitude() < 150_000 ? Math.acos(Math.max(-1, Math.min(1, dot(dir, k1.vr) / vrn))) / DEG : 0;
    this.accel = (thrust + k1.drag) / mass;
    if (this.q > this.maxQ) {
      this.maxQ = this.q;
      this.maxQT = this.t;
    }
    this.maxG = Math.max(this.maxG, this.accel / G0);
    this.irradiate(h);
    this.checks();
  }

  private burn(i: number, flow: number, h: number) {
    this.fuel[i] = Math.max(0, this.fuel[i] - flow * h);
    this.burned[i] += h;
    if (this.fuel[i] <= 0.5) {
      this.fuel[i] = 0;
      this.log('burnout', undefined, this.rocket.stages[i].key);
    }
  }

  /** Adds the step's dose (trapezoid on the rate) and notes the first time into each belt and out of them. */
  private irradiate(h: number) {
    const rad = doseAt(fixed(this.r, spinAngle(this.setup.epoch, this.t)));
    const was = this.rad ?? rad;
    this.dose += ((was.rate + rad.rate) / 2) * (h / 3600);
    this.beltDose += ((was.trapped + rad.trapped) / 2) * (h / 3600);
    this.rad = rad;
    if (rad.zone) this.log(rad.zone === 'saa' ? 'saa' : rad.zone === 'inner' ? 'innerBelt' : 'outerBelt', rad.rate);
    // Out past both belts (L over 7) after going through them.
    if (rad.L > 7 && (this.has('innerBelt') || this.has('outerBelt'))) this.log('beltsOut', this.beltDose);
  }

  private checks() {
    const z = this.altitude();
    if (this.maxQ > 1000 && this.q < this.maxQ * 0.9 && z > 8000) this.log('maxq', this.maxQ);
    if (this.shroud && z > 110_000) {
      this.shroud = false;
      this.log('shroud');
    }
    if (z > 100_000) this.log('space');
    if (this.q > this.rocket.qLimit || this.q * this.alpha > Q_ALPHA_LIMIT) {
      this.finish('breakup', norm(relativeVelocity(this.r, this.v)));
      return;
    }
    if (this.released && z < Math.min(0, this.ground) - 30) {
      this.finish('crash', norm(relativeVelocity(this.r, this.v)));
      return;
    }
    const m = this.moon.at(this.t);
    const dm = norm(sub(this.r, m)) - R_MOON;
    if (dm < this.minMoon) {
      this.minMoon = dm;
      this.minMoonT = this.t;
    }
    if (dm < MOON_GOAL) this.log('moon', dm);
    if (dm < 0) {
      this.finish('moonCrash', norm(sub(this.v, this.moonVelocity())));
      return;
    }
    if (this.thrust === 0 && this.released) {
      const el = elements(this.r, this.v);
      if (el.energy > 0) this.log('escape');
      else if (el.perigee > 140_000 && z > 140_000) this.log('orbit', el.perigee);
    }
  }

  moonVelocity(): V3 {
    const a = this.moon.at(this.t - 30), b = this.moon.at(this.t + 30);
    return scale(sub(b, a), 1 / 60);
  }

  private finish(kind: EndKind, speed: number) {
    this.end = { kind, t: this.t, speed };
    this.thrust = 0;
    this.log(kind, speed);
  }

  /** Records an event once (stages and burnouts once per stage). */
  log(key: EventKey, value?: number, name?: string) {
    const once: EventKey[] = ['liftoff', 'maxq', 'shroud', 'space', 'orbit', 'escape', 'moon', 'ignition', 'saa', 'innerBelt', 'outerBelt', 'beltsOut'];
    if (once.includes(key)) {
      if (this.flagged.has(key)) return;
      this.flagged.add(key);
    }
    if (key === 'burnout') {
      const id = `burnout:${name}` as EventKey;
      if (this.flagged.has(id)) return;
      this.flagged.add(id);
    }
    const prev = this.events.at(-1);
    const recent = prev && this.t - prev.t < 1;
    // A cutoff right after a burnout or a separation says nothing new.
    if (key === 'cutoff' && recent && (prev.key === 'burnout' || prev.key === 'stage' || prev.key === 'cutoff')) return;
    if (key === 'relight' && recent && prev.key === 'relight') return;
    this.events.push({ t: this.t, key, value, name });
  }

  has(key: EventKey) {
    return this.flagged.has(key);
  }

  /** Drop the active stage. Returns false when there is nothing left to drop. */
  separate(): boolean {
    if (!this.released || this.end || this.stage >= this.rocket.stages.length - 1) return false;
    const s = this.rocket.stages[this.stage];
    this.events.push({ t: this.t, key: 'stage', name: s.key });
    this.stage++;
    return true;
  }

  deltaV(): number {
    return idealDeltaV(this.rocket, this.stage, this.fuel, this.setup.payload, this.shroud);
  }

  /** Propellant left in the stages still attached, kg. */
  propellant(): number {
    let p = 0;
    for (let i = this.stage; i < this.fuel.length; i++) p += this.fuel[i];
    return p;
  }

  /** Propellant of the active stage (and the core beside boosters), as a fraction of its load. */
  stageFill(): number {
    const s = this.rocket.stages[this.stage];
    return s ? this.fuel[this.stage] / s.prop : 0;
  }

  /** Angle (deg) from the vehicle to the Moon, measured forward along the orbit: what to wait for before heading out. */
  moonPhase(): number {
    const m = this.moon.at(this.t);
    const n = unit(cross(this.r, this.v));
    const mp = sub(m, scale(n, dot(m, n))); // Moon projected on the orbit's plane
    const a = Math.atan2(dot(cross(this.r, mp), n), dot(this.r, mp)) / DEG;
    return (a + 360) % 360;
  }

  /** Two-body orbit around the Earth. */
  orbit() {
    return elements(this.r, this.v);
  }
}

// ---------- the path ahead with the engines off ----------

export interface Prediction {
  points: V3[];
  times: number[];
  end: 'ground' | 'moon' | 'orbit' | 'horizon';
  /** Closest pass to the Moon's surface along the way, m, and when. */
  moonAlt: number;
  moonT: number;
}

/**
 * Coasts a copy of the state forward (gravity, the Moon, the air) until it hits the ground or the Moon, closes one
 * orbit, or runs out of horizon. Adaptive step: about 1 % of the time it takes to cross the distance to the nearer body.
 */
export function predict(f: Flight, maxSteps = 2600): Prediction {
  let r = f.r, v = f.v, t = f.t;
  const mass = f.mass(), area = f.area();
  const el = elements(r, v);
  const bound = el.energy < 0 && el.apogee < 150_000_000;
  const horizon = bound ? Math.min(2 * Math.PI * Math.sqrt(el.a ** 3 / MU_EARTH) * 1.02, 3 * 86400) : 10 * 86400;
  const points: V3[] = [r];
  const times: number[] = [t];
  let moonAlt = Infinity, moonT = t;
  let end: Prediction['end'] = 'horizon';
  let swept = 0;
  let last = r;
  const acc = (tt: number, rr: V3, vv: V3): V3 => {
    let a = earthGravity(rr);
    a = add(a, thirdBody(rr, f.moon.at(tt), MU_MOON));
    const z = altitude(rr);
    if (z < 150_000) {
      const air = atmosphere(z);
      const vr = relativeVelocity(rr, vv);
      const s = norm(vr);
      if (s > 0) a = addScaled(a, vr, -(0.5 * air.rho * s * dragCoefficient(s / air.a) * area) / mass);
    }
    return a;
  };
  for (let n = 0; n < maxSteps && t - f.t < horizon; n++) {
    const rn = norm(r), vn = norm(v);
    const z = altitude(r);
    const m = f.moon.at(t);
    const dm = norm(sub(r, m));
    let h = 0.012 * Math.min(rn / vn, dm / Math.max(1, vn * 0.5));
    if (z < 150_000) h = Math.min(h, 2);
    h = Math.max(0.5, Math.min(h, 1800));
    const k1 = acc(t, r, v);
    const r2 = addScaled(r, v, h / 2), v2 = addScaled(v, k1, h / 2);
    const k2 = acc(t + h / 2, r2, v2);
    const r3 = addScaled(r, v2, h / 2), v3 = addScaled(v, k2, h / 2);
    const k3 = acc(t + h / 2, r3, v3);
    const r4 = addScaled(r, v3, h), v4 = addScaled(v, k3, h);
    const k4 = acc(t + h, r4, v4);
    r = addScaled(r, add(add(v, scale(add(v2, v3), 2)), v4), h / 6);
    v = addScaled(v, add(add(k1, scale(add(k2, k3), 2)), k4), h / 6);
    t += h;
    const da = Math.acos(Math.max(-1, Math.min(1, dot(last, r) / (norm(last) * norm(r)))));
    swept += da;
    last = r;
    points.push(r);
    times.push(t);
    const ma = norm(sub(r, f.moon.at(t))) - R_MOON;
    if (ma < moonAlt) {
      moonAlt = ma;
      moonT = t;
    }
    if (ma < 0) {
      end = 'moon';
      break;
    }
    if (altitude(r) < 0) {
      end = 'ground';
      break;
    }
    if (bound && swept > 2 * Math.PI) {
      end = 'orbit';
      break;
    }
  }
  return { points, times, end, moonAlt, moonT };
}

// ---------- when to launch for the Moon ----------

/**
 * The first launch time after `from` whose plane holds the Moon three and a half days later, which is when a ship
 * leaving a few hours after launch would get there. Tries the chosen azimuth first and then ones further from it,
 * since a plane can only reach the Moon when it is inclined at least as much as the Moon's declination.
 */
export function lunarWindow(site: Site, azimuth: number, from: number): { epoch: number; azimuth: number } | null {
  const moon = new MoonTrack(from);
  const arrive = 3.5 * 86400;
  const offPlane = (az: number, t: number) => {
    const r = padPosition(site, from, t);
    const n = planeNormal(r, az);
    return dot(n, unit(moon.at(t + arrive)));
  };
  const tries = [0, -10, 10, -20, 20, -30, 30, -45, 45].map((d) => azimuth + d).filter((a) => a > 0 && a < 180);
  for (const az of tries) {
    let prev = offPlane(az, 1800);
    for (let t = 1800 + 600; t < 2.5 * 86400; t += 600) {
      const cur = offPlane(az, t);
      if (Math.sign(cur) !== Math.sign(prev)) {
        let lo = t - 600, hi = t;
        for (let k = 0; k < 30; k++) {
          const mid = (lo + hi) / 2;
          if (Math.sign(offPlane(az, mid)) === Math.sign(prev)) lo = mid;
          else hi = mid;
        }
        return { epoch: from + Math.round(hi) * 1000, azimuth: az };
      }
      prev = cur;
    }
  }
  return null;
}

export const EARTH_RADIUS = R_EARTH;
