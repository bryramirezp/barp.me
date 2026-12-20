// The rockets you can fly. Masses in kg, forces in N, lengths in m. SLS comes from the Artemis I model next door
// (src/vuelo/sls.ts, sources in scripts/vuelo/SIM-SPEC.md); Falcon 9 and Saturn V are rounded public figures
// (SpaceX's Falcon user's guide and Wikipedia for Falcon 9 Block 5, NASA's Saturn V flight evaluation of Apollo 11).

import { G0, P0 } from '../vuelo/consts.ts';
import * as S from '../vuelo/sls.ts';

export interface Stage {
  key: string;
  dry: number;
  prop: number;
  /** Vacuum thrust at full throttle, or the solid motor's vacuum thrust t seconds after ignition. */
  thrust: number | ((t: number) => number);
  isp: number; // vacuum specific impulse, s
  exitArea: number; // total nozzle exit area, m²: thrust drops by p · exitArea in the air
  minThrottle: number; // 1 means on or off; solids cannot be stopped at all
  solid?: boolean;
  /** Burns together with the next stage (boosters strapped to a core). */
  parallel?: boolean;
  /** A solid motor's burn time, s. */
  burn?: number;
  look: { length: number; diameter: number; color: string; count?: number };
}

export interface Rocket {
  key: 'sls' | 'falcon9' | 'saturn5';
  name: string;
  stages: Stage[];
  payload: { mass: number; min: number; max: number; length: number; diameter: number; color: string };
  /** Escape tower or fairing, dropped above 110 km. */
  shroud: number;
  area: number; // cross-section at liftoff, m²
  qLimit: number; // dynamic pressure the structure takes, Pa
}

const circle = (d: number) => (Math.PI * d * d) / 4;

export const ROCKETS: Rocket[] = [
  {
    key: 'sls',
    name: 'SLS Block 1',
    stages: [
      {
        key: 'srb', dry: 2 * S.SRB_EMPTY, prop: 2 * S.SRB_PROP, thrust: (t) => 2 * S.srbThrustVac(t), isp: S.SRB_ISP_VAC,
        exitArea: 2 * S.SRB_EXIT_AREA, minThrottle: 1, solid: true, parallel: true, burn: S.SRB_SEP,
        look: { length: 54, diameter: 3.71, color: '#e9e6df', count: 2 },
      },
      {
        key: 'core', dry: S.CORE_DRY + S.LVSA, prop: S.CORE_PROP_LOADED - S.CORE_PROP_PAD, thrust: S.RS25_COUNT * S.RS25_F_VAC,
        isp: S.RS25_ISP_VAC, exitArea: S.RS25_COUNT * S.RS25_EXIT_AREA, minThrottle: S.RS25_MIN_THROTTLE,
        look: { length: 65, diameter: 8.4, color: '#c8692c' },
      },
      {
        key: 'icps', dry: S.ICPS_DRY + S.OSA, prop: S.ICPS_PROP, thrust: S.RL10_F, isp: S.RL10_ISP, exitArea: 3.6, minThrottle: 1,
        look: { length: 13.7, diameter: 5, color: '#e9e6df' },
      },
    ],
    payload: { mass: S.ORION_GROSS - S.LAS - S.SM_FAIRINGS, min: 5_000, max: 60_000, length: 11, diameter: 5, color: '#d9dde3' },
    shroud: S.LAS + S.SM_FAIRINGS,
    area: S.AREA_STACK,
    qLimit: 60_000,
  },
  {
    key: 'falcon9',
    name: 'Falcon 9',
    stages: [
      {
        key: 'f9s1', dry: 25_600, prop: 395_700, thrust: 9 * 914_000, isp: 311, exitArea: (9 * (914_000 - 845_000)) / P0, minThrottle: 0.57,
        look: { length: 47.7, diameter: 3.7, color: '#eceae6' },
      },
      {
        key: 'f9s2', dry: 3_900, prop: 92_670, thrust: 981_000, isp: 348, exitArea: 4.9, minThrottle: 0.39,
        look: { length: 13.8, diameter: 3.7, color: '#eceae6' },
      },
    ],
    payload: { mass: 8_000, min: 500, max: 25_000, length: 13.1, diameter: 5.2, color: '#f4f3f0' },
    shroud: 1_900,
    area: circle(3.7),
    qLimit: 55_000,
  },
  {
    key: 'saturn5',
    name: 'Saturn V',
    stages: [
      {
        key: 'sic', dry: 131_000, prop: 2_160_000, thrust: 5 * 7_770_000, isp: 304, exitArea: (5 * (7_770_000 - 6_770_000)) / P0, minThrottle: 1,
        look: { length: 42, diameter: 10.1, color: '#f1efea' },
      },
      {
        key: 'sii', dry: 41_000, prop: 444_000, thrust: 5 * 1_033_000, isp: 421, exitArea: 5 * 3.1, minThrottle: 1,
        look: { length: 24.9, diameter: 10.1, color: '#f1efea' },
      },
      {
        key: 'sivb', dry: 12_000, prop: 107_000, thrust: 1_033_000, isp: 421, exitArea: 3.1, minThrottle: 1,
        look: { length: 17.8, diameter: 6.6, color: '#f1efea' },
      },
    ],
    payload: { mass: 45_700, min: 5_000, max: 60_000, length: 21, diameter: 6.6, color: '#d6d9de' },
    shroud: 4_200,
    area: circle(10.1),
    qLimit: 60_000,
  },
];

export const rocketByKey = (k: string) => ROCKETS.find((r) => r.key === k) ?? ROCKETS[0];

export const thrustOf = (s: Stage, burnTime: number) => (typeof s.thrust === 'number' ? s.thrust : s.thrust(burnTime));
/** Mass flow at full throttle: vacuum thrust over effective exhaust speed. */
export const flowOf = (s: Stage, burnTime: number) => thrustOf(s, burnTime) / (s.isp * G0);

export const liftoffMass = (r: Rocket, payload: number) =>
  r.stages.reduce((m, s) => m + s.dry + s.prop, 0) + payload + r.shroud;

/**
 * Ideal Δv in vacuum (Tsiolkovsky, stage by stage) from a given state: stage index, propellant left in each stage,
 * the payload and whether the shroud is still on. Boosters that burn beside a core are counted as burning together
 * at full throttle until they run out, with the thrust-weighted exhaust speed of the pair.
 */
export function idealDeltaV(r: Rocket, stage: number, left: number[], payload: number, shroud: boolean): number {
  let dv = 0;
  const fuel = left.slice();
  const upper = (from: number) => {
    let m = payload + (shroud ? r.shroud : 0);
    for (let j = from; j < r.stages.length; j++) m += r.stages[j].dry + fuel[j];
    return m;
  };
  for (let i = stage; i < r.stages.length; i++) {
    const s = r.stages[i];
    if (s.parallel && i + 1 < r.stages.length && fuel[i] > 0) {
      const n = r.stages[i + 1];
      // The core at full throttle beside the boosters for as long as they burn.
      const burn = s.burn ?? fuel[i] / flowOf(s, 0);
      const coreFlow = flowOf(n, 0);
      const coreUsed = Math.min(fuel[i + 1], coreFlow * burn);
      const m0 = upper(i);
      const m1 = m0 - fuel[i] - coreUsed;
      const ve = (fuel[i] * s.isp + coreUsed * n.isp) / (fuel[i] + coreUsed) * G0;
      dv += ve * Math.log(m0 / m1);
      fuel[i] = 0;
      fuel[i + 1] -= coreUsed;
      continue;
    }
    if (fuel[i] <= 0) continue;
    const m0 = upper(i);
    dv += s.isp * G0 * Math.log(m0 / (m0 - fuel[i]));
    fuel[i] = 0;
  }
  return dv;
}
