// What goes up, year by year, in each scenario of the future mode.
import { SHELLS, shellOf, type FutureData, type Scenario } from './future.ts';

export const DEPLOY_FROM = 2027;
export const DEPLOY_YEARS = 9; // built out by 2036, the pace filings commonly promise

/** Constellations filed but mostly not yet built, with the sizes and heights their filings give (see "How it works"). */
export const ANNOUNCED = [
  { name: 'Amazon Kuiper', satellites: 3236, shellsKm: [590, 610, 630] },
  { name: 'Guowang', satellites: 12992, shellsKm: [500, 550, 600, 1145] },
  { name: 'Qianfan', satellites: 15000, shellsKm: [800, 1070] }, // near-polar, 800–1 070 km in reports; filings not public
];

/** Launches a year to build a constellation from nothing over the deployment years, then keep it full. */
function buildOut(total: number, year: number, lifetime: number): number {
  if (year < DEPLOY_FROM) return 0;
  const t = Math.min(year - DEPLOY_FROM, DEPLOY_YEARS);
  const growing = year < DEPLOY_FROM + DEPLOY_YEARS ? total / DEPLOY_YEARS : 0;
  return growing + (total * (t / DEPLOY_YEARS)) / lifetime;
}

export interface Custom { growth: number; constellation: number; altitudeKm: number; disposal: number }

export function makeScenario(kind: 'today' | 'announced' | 'custom', data: FutureData, lifetime: number, custom?: Custom): Scenario {
  const today = data.launches.payloads, rockets = data.launches.rockets;
  const rocketRate = (_: number, s: number) => rockets[s];
  if (kind === 'today') return { launches: (_, s) => today[s], rockets: rocketRate, disposal: 0.95 };
  if (kind === 'announced') {
    const extra = new Map<number, number>(); // shell → share of all announced satellites
    for (const c of ANNOUNCED) for (const h of c.shellsKm) { const s = shellOf(h); extra.set(s, (extra.get(s) ?? 0) + c.satellites / c.shellsKm.length); }
    return { launches: (y, s) => today[s] + buildOut(extra.get(s) ?? 0, y, lifetime), rockets: rocketRate, disposal: 0.95 };
  }
  const c = custom!;
  const mine = shellOf(c.altitudeKm);
  const start = data.startYear;
  return {
    launches: (y, s) => today[s] * (1 + c.growth) ** Math.max(0, y - start) + (s === mine ? buildOut(c.constellation, y, lifetime) : 0),
    rockets: (y, s) => rockets[s] * (1 + c.growth) ** Math.max(0, y - start),
    disposal: c.disposal,
  };
}

export const totalLaunches = (sc: Scenario, year: number) => { let n = 0; for (let s = 0; s < SHELLS; s++) n += sc.launches(year, s); return n; };
