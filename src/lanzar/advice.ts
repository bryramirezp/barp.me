// What the player should do right now on the way up: one thing, in the order a real ascent needs it. The live hint
// shows it and the tests fly a slow player who does only this, so the advice is known to reach orbit.

import type { Flight } from './sim.ts';

export type Advice =
  | { kind: 'stage' }
  | { kind: 'cut' }
  | { kind: 'kick'; want: number; now: number }
  | { kind: 'prograde' }
  | { kind: 'lower' | 'raise'; want: number; now: number }
  | { kind: 'ok' }
  | { kind: 'falling' };

/** The nose is tipped this far over before the velocity takes over: the pitch kick. */
export const KICK = 84;
/** Below this height the air is thick: steering by hand there tears the rocket apart. */
const THICK = 35_000;

export function advice(f: Flight, goalPerigee = 140_000, kick = KICK): Advice | null {
  if (!f.released || f.end) return null;
  if (parked(f)) return null; // the climb is over: whatever burns now is the player's own manoeuvre
  const el = f.orbit();
  const z = f.altitude();
  const last = f.stage >= f.rocket.stages.length - 1;
  if (!last && f.fuel[f.stage] === 0) return { kind: 'stage' };
  const orbiting = el.perigee > goalPerigee;
  if (f.thrust > 0 && orbiting) return { kind: 'cut' };
  if (f.thrust > 0 && z < 200_000) {
    const now = f.nosePitch();
    if (z < 600) return null;
    if (z < THICK) {
      // A small lean while the rocket is still slow, then let the velocity carry it over: the gravity turn.
      if (f.prograde) return { kind: 'ok' };
      if (now > kick + 1) return { kind: 'kick', want: kick, now };
      return { kind: 'prograde' };
    }
    if (f.prograde) return { kind: 'ok' };
    const want = f.guide();
    if (now - want > 6) return { kind: 'lower', want, now };
    if (want - now > 6) return { kind: 'raise', want, now };
    return { kind: 'ok' };
  }
  const left = f.fuel.slice(f.stage).some((v) => v > 0);
  if (f.thrust === 0 && left && el.perigee < 0 && z > 60_000 && el.energy < 0) return { kind: 'falling' };
  return null;
}

/** Coasting in orbit once (the sim logs "orbit" only with the engine off): the ascent is behind. */
export function parked(f: Flight): boolean {
  return f.has('orbit');
}

// ---------- from a parking orbit to the Moon ----------
//
// The burn starts when the Moon is about this far ahead of the rocket around the orbit: the path then meets the
// Moon on its far side a little under four days later (found by flying it; see scripts/lanzar/sim.test.ts).

export const MOON_LEAD = 145;
const MOON_WINDOW = 8;
/** Δv a burn from low orbit to the Moon takes, with a margin. */
export const MOON_DV = 3_150;
/** Apogee past which the end of the burn is seconds away: time runs at 1× from here. */
export const MOON_READY = 150_000_000;

export type MoonAdvice =
  | { kind: 'stage' }
  | { kind: 'moonWait'; lead: number; wait: number }
  | { kind: 'moonFuel'; left: number }
  | { kind: 'moonPrograde' }
  | { kind: 'moonBurn' }
  | { kind: 'moonKeep' }
  | { kind: 'moonReady' }
  | { kind: 'moonCut' }
  | { kind: 'moonCoast'; days: number }
  | { kind: 'moonMiss' };

/** How far ahead of the rocket the Moon is around its orbit, in degrees from 0 to 360. */
export function moonLead(f: Flight): number {
  const r = f.r, v = f.v;
  const h = norm3(cross3(r, v));
  const m = f.moon.at(f.t);
  const k = m[0] * h[0] + m[1] * h[1] + m[2] * h[2];
  const mp = norm3([m[0] - k * h[0], m[1] - k * h[1], m[2] - k * h[2]]);
  const ru = norm3(r);
  const c = cross3(ru, mp);
  const a = (Math.atan2(c[0] * h[0] + c[1] * h[1] + c[2] * h[2], ru[0] * mp[0] + ru[1] * mp[1] + ru[2] * mp[2]) * 180) / Math.PI;
  return (a + 360) % 360;
}

/** The next move towards the Moon, once in orbit. `moonAlt` and `moonT` are the prediction's closest pass. */
export function moonAdvice(f: Flight, moonAlt: number, moonT: number): MoonAdvice | null {
  if (!f.released || f.end) return null;
  const el = f.orbit();
  if (!parked(f) && el.apogee < 100_000_000) return null; // still climbing: the ascent advice has it
  const burning = f.thrust > 0;
  // The pass sweeps in and back out of 8,000 km in about four seconds of burn: called at the way in, a cut at once
  // or a few seconds late both land within the 10,000 km goal.
  const close = moonAlt < 8_000_000;
  const last = f.stage >= f.rocket.stages.length - 1;
  if (!last && f.fuel[f.stage] === 0) return { kind: 'stage' };
  if (burning) {
    if (close || el.apogee > 600_000_000 || el.energy >= 0) return { kind: 'moonCut' };
    if (el.apogee > MOON_READY) return { kind: 'moonReady' };
    return el.apogee > 100_000_000 || f.prograde ? { kind: 'moonKeep' } : { kind: 'moonPrograde' };
  }
  if (el.apogee > 100_000_000) {
    if (moonAlt < 10_000_000) return { kind: 'moonCoast', days: Math.max(0, (moonT - f.t) / 86400) };
    return { kind: 'moonMiss' };
  }
  // Started and stopped (a stage ran dry, or the player let go): light it again, the window is still open.
  if (el.apogee - el.perigee > 600_000) return f.prograde ? { kind: 'moonBurn' } : { kind: 'moonPrograde' };
  if (f.deltaV() < MOON_DV) return { kind: 'moonFuel', left: f.deltaV() };
  const lead = moonLead(f);
  const off = ((lead - MOON_LEAD + 540) % 360) - 180;
  if (Math.abs(off) <= MOON_WINDOW) return f.prograde ? { kind: 'moonBurn' } : { kind: 'moonPrograde' };
  // The rocket gains on the Moon by one lap per orbit: the lead shrinks at that rate.
  const period = 2 * Math.PI * Math.sqrt(el.a ** 3 / 3.986004418e14);
  const wait = (((lead - MOON_LEAD + 360) % 360) / 360) * period;
  return { kind: 'moonWait', lead, wait };
}

function cross3(a: number[], b: number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm3(a: number[]): number[] {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}
