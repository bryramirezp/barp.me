// Runs Empuje's flights off the main thread: one design (its best payload and that flight), every source on the same
// rocket, and sweeps of one variable. Sweeps and comparisons stream a point at a time.

import { fly, maxPayload, sweepValues, type Design, type Flight, type SweepKey } from './model.ts';
import { SOURCES } from './sources.ts';

export type Request =
  | { type: 'design'; id: number; design: Design }
  | { type: 'compare'; id: number; design: Design }
  | { type: 'sweep'; id: number; design: Design; key: SweepKey };

export interface Best {
  payload: number;
  flight: Flight;
}

export type Reply =
  | { type: 'design'; id: number; best: Best }
  | { type: 'compare'; id: number; key: string; payload: number; time: number; outcome: string }
  | { type: 'sweep'; id: number; i: number; n: number; value: number; payload: number; time: number }
  | { type: 'done'; id: number };

/** The best this design can do; if it cannot carry anything, the empty flight shows why. */
export function best(d: Design, record: boolean): Best {
  const { payload } = maxPayload(d);
  const flight = fly({ ...d, payload }, { record });
  return { payload, flight };
}

// Only the latest request of each kind matters: a newer one stops an older loop between points.
const latest: Record<string, number> = {};

const post = (r: Reply) => (self as unknown as Worker).postMessage(r);
const pause = () => new Promise((r) => setTimeout(r, 0));

self.onmessage = async (e: MessageEvent<Request>) => {
  const m = e.data;
  latest[m.type] = m.id;
  if (m.type === 'design') {
    post({ type: 'design', id: m.id, best: best(m.design, true) });
  } else if (m.type === 'compare') {
    for (const s of SOURCES) {
      await pause();
      if (latest.compare !== m.id) return;
      const b = best({ ...m.design, source: s, ve: s.ve, specificPower: s.specificPower }, false);
      post({ type: 'compare', id: m.id, key: s.key, payload: b.payload, time: b.flight.success ? b.flight.time : NaN, outcome: b.flight.outcome });
    }
    post({ type: 'done', id: m.id });
  } else {
    const values = sweepValues(m.key, 28);
    for (let i = 0; i < values.length; i++) {
      await pause();
      if (latest.sweep !== m.id) return;
      const b = best({ ...m.design, [m.key]: values[i] }, false);
      post({ type: 'sweep', id: m.id, i, n: values.length, value: values[i], payload: b.payload, time: b.flight.success ? b.flight.time : NaN });
    }
    post({ type: 'done', id: m.id });
  }
};
