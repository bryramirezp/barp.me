// Runs the future model off the main thread: a scenario with its no-return test takes a second or two.
import data from './future-data.json';
import validation from './validation-future.json';
import { project, MOCAT, SHELLS, type FutureData } from './future.ts';
import { makeScenario, totalLaunches, type Custom } from './scenarios.ts';

export interface FutureRequest { id: number; kind: 'today' | 'announced' | 'custom'; custom?: Custom; years: number }
export interface FutureReply {
  id: number;
  startYear: number;
  years: { year: number; active: number; derelict: number; debris: number; collisions: number; activeLost: number; launches: number }[];
  /** Per year, per shell: working, derelict and debris counts, packed as [year][kind][shell]. */
  shells: Float32Array;
  noReturn: number | null;
  growthToday: number;
  collapsedAt: number | null;
}

const future = data as FutureData;
const params = { ...MOCAT, solar: validation.fittedSolar };

self.onmessage = (event: MessageEvent<FutureRequest>) => {
  const { id, kind, custom, years } = event.data;
  const scenario = makeScenario(kind, future, params.lifetimeYears, custom);
  const outcome = project(future, scenario, params, future.startYear + years);
  const shells = new Float32Array(outcome.records.length * 3 * SHELLS);
  outcome.records.forEach((r, y) => {
    shells.set(r.perShell.active, (y * 3) * SHELLS);
    shells.set(r.perShell.derelict, (y * 3 + 1) * SHELLS);
    shells.set(r.perShell.debris, (y * 3 + 2) * SHELLS);
  });
  const reply: FutureReply = {
    id, startYear: future.startYear,
    years: outcome.records.map(r => ({ year: r.year, active: r.active, derelict: r.derelict, debris: r.debris, collisions: r.collisions, activeLost: r.activeLost, launches: totalLaunches(scenario, r.year) })),
    shells, noReturn: outcome.noReturn, growthToday: outcome.growth[0], collapsedAt: outcome.collapsedAt,
  };
  (self as unknown as Worker).postMessage(reply, [shells.buffer]);
};
