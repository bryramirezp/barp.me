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
