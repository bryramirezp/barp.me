// Phase 5: what if the upper stage were different?
//
// The SLS core stage takes the upper stack to the 1,806 × 29.6 km insertion orbit; on Artemis I that stack weighed
// 60.7 t (ICPS, stage adapter, Orion) and the core still had its 10 t residual, so 60.7 t is the cap here. For each
// upper stage the lab finds the largest payload it can push to the energy Artemis I's TLI reached (enough to meet the
// Moon), flying the same perigee raise and TLI as phase 3 with that stage's engine, by bisection on the payload.
// With the real ICPS this should give NASA's published "more than 27 t to TLI".

import { G0 } from './consts.ts';
import { julian } from './frames.ts';
import { elements } from './frames.ts';
import { simulateAscent } from './ascent.ts';
import { burn, coast, DEFAULT_MISSION, PRM_TARGET_PERIGEE, T_PRM, T_TLI, type Engine, type Point } from './upper.ts';
import * as S from './sls.ts';

export const STACK_CAP = S.ICPS_GROSS + S.OSA + S.ORION_GROSS - S.SM_FAIRINGS - S.LAS; // 60,715 kg at core separation

export interface UpperStage {
  key: string;
  name: { en: string; es: string };
  engine: Engine;
  engineMass: number; // kg
  dry: number; // kg, stage without propellant (engine included)
  maxProp: number; // kg
  note: { en: string; es: string };
}

// LH2-only stages: same 5.1 m × 13.7 m envelope as the ICPS holds about 17 t of liquid hydrogen (70.8 kg/m³);
// tanks, insulation and structure taken as 15 % of that plus 1 t of avionics and adapter (ASSUMPTION).
const NTR_TANKS = 0.15 * 17_000 + 1_000;

export const STAGES: UpperStage[] = [
  {
    key: 'icps',
    name: { en: 'ICPS (as flown)', es: 'ICPS (la que voló)' },
    engine: { thrust: S.RL10_F, isp: S.RL10_ISP },
    engineMass: 300,
    dry: S.ICPS_DRY,
    maxProp: S.ICPS_PROP,
    note: { en: 'RL10B-2, hydrogen and oxygen. NASA quotes more than 27 t to TLI.', es: 'RL10B-2, hidrógeno y oxígeno. La NASA da más de 27 t a la inyección translunar.' },
  },
  {
    key: 'snre',
    name: { en: 'Small nuclear stage (SNRE)', es: 'Etapa nuclear pequeña (SNRE)' },
    engine: { thrust: 73_000, isp: 875 },
    engineMass: 2_500,
    dry: 2_500 + NTR_TANKS,
    maxProp: 17_000,
    note: {
      en: 'NASA\'s Small Nuclear Rocket Engine: 16.4 klbf, 875 s (Borowski & Sefcik 2015). Engine mass assumed. Liquid hydrogen only, so bulky tanks.',
      es: 'El Small Nuclear Rocket Engine de la NASA: 16,4 klbf, 875 s (Borowski y Sefcik 2015). Masa del motor supuesta. Solo hidrógeno líquido, así que tanques voluminosos.',
    },
  },
  {
    key: 'nerva',
    name: { en: 'NERVA-class nuclear stage', es: 'Etapa nuclear tipo NERVA' },
    engine: { thrust: 333_600, isp: 825 },
    engineMass: 10_430,
    dry: 10_430 + NTR_TANKS,
    maxProp: 17_000,
    note: {
      en: '1960s NERVA: 75,000 lbf, 825 s (NASA 1970); 23,000 lb engine goal. Twice the Isp, but the reactor is heavy.',
      es: 'El NERVA de los años 60: 75 000 lbf, 825 s (NASA 1970); meta de 23 000 lb de motor. El doble de Isp, pero el reactor pesa.',
    },
  },
  {
    key: 'magic',
    name: { en: 'ICPS with a nuclear Isp (imaginary)', es: 'ICPS con Isp nuclear (imaginaria)' },
    engine: { thrust: S.RL10_F, isp: 875 },
    engineMass: 300,
    dry: S.ICPS_DRY,
    maxProp: S.ICPS_PROP,
    note: {
      en: 'Not a real engine: the ICPS\'s own tanks and mass with 875 s. It shows how much of the gain is the Isp alone.',
      es: 'No es un motor real: los tanques y la masa de la ICPS con 875 s. Muestra cuánto de la ganancia es solo el Isp.',
    },
  },
];

/** A stage built from the lab's sliders. */
export interface StageDesign {
  isp: number; // s
  thrust: number; // N
  engineMass: number; // kg
  prop: number; // kg loaded
  hydrogenOnly: boolean; // nuclear thermal stages burn hydrogen alone
}

// Tanks and structure as a function of the propellant: hydrogen and oxygen at 11.72 % of the load, which with a 300 kg
// RL10 gives the ICPS's 3.7 t empty for its 29 t; hydrogen alone needs bulkier tanks, 15 % plus 1 t (as above).
// The ICPS envelope holds at most 29 t of hydrogen and oxygen or 17 t of hydrogen.
export const MAX_PROP = { hydrolox: S.ICPS_PROP, hydrogen: 17_000 };
export const tankMass = (prop: number, hydrogenOnly: boolean) => (hydrogenOnly ? 0.15 * prop + 1_000 : 0.1172 * prop);

export function stageFrom(d: StageDesign): UpperStage {
  return {
    key: 'custom',
    name: { en: 'Your stage', es: 'Tu etapa' },
    engine: { thrust: d.thrust, isp: d.isp },
    engineMass: d.engineMass,
    dry: d.engineMass + tankMass(d.prop, d.hydrogenOnly),
    maxProp: d.prop,
    note: { en: '', es: '' },
  };
}

export const PRESETS: Record<'icps' | 'snre' | 'nerva', StageDesign> = {
  icps: { isp: S.RL10_ISP, thrust: S.RL10_F, engineMass: 300, prop: S.ICPS_PROP, hydrogenOnly: false },
  snre: { isp: 875, thrust: 73_000, engineMass: 2_500, prop: 17_000, hydrogenOnly: true },
  nerva: { isp: 825, thrust: 333_600, engineMass: 10_430, prop: 17_000, hydrogenOnly: true },
};

export interface LabResult {
  stage: UpperStage;
  payload: number; // kg to the Artemis I TLI energy
  propellant: number; // kg loaded
  tliDuration: number; // s
  thrustToWeight: number; // stage engine thrust / engine weight
}

const ascent = simulateAscent(DEFAULT_MISSION.ascent);
const JD0 = julian(DEFAULT_MISSION.ascent.liftoff);
const TLI_START = T_TLI + (DEFAULT_MISSION.tliShift ?? 0);

/** Fly the perigee raise and TLI with this stage and payload; true if it reaches the TLI energy. */
function reaches(stage: UpperStage, payload: number): { ok: boolean; prop: number; tli: number } {
  const prop = Math.min(stage.maxProp, STACK_CAP - stage.dry - S.OSA - payload);
  if (prop <= 0) return { ok: false, prop, tli: 0 };
  const empty = stage.dry + S.OSA + payload;
  const path: Point[] = [];
  const f = ascent.final;
  let s = coast(f.t, [...f.r, ...f.v], T_PRM, JD0, path, 1e9);
  let b = burn(T_PRM, [...s.y, empty + prop], JD0, path, (y) => elements([y[0], y[1], y[2]], [y[3], y[4], y[5]]).perigee - PRM_TARGET_PERIGEE, 0, stage.engine, empty);
  if (b.exhausted) return { ok: false, prop, tli: 0 };
  s = coast(b.t, b.y.slice(0, 6), TLI_START, JD0, path, 1e9);
  const energy = (y: number[]) => 0.5 * (y[3] ** 2 + y[4] ** 2 + y[5] ** 2) - 3.986004418e14 / Math.hypot(y[0], y[1], y[2]);
  const t0 = TLI_START;
  b = burn(t0, [...s.y, b.y[6]], JD0, path, (y) => energy(y) - DEFAULT_MISSION.tliEnergy, 0, stage.engine, empty);
  return { ok: !b.exhausted, prop, tli: b.t - t0 };
}

/** Largest payload the stage can take to the Artemis I TLI energy (kg, to 50 kg). */
export function payloadToTli(stage: UpperStage): LabResult {
  let lo = 0;
  let hi = STACK_CAP - stage.dry - S.OSA;
  let best = { prop: 0, tli: 0 };
  if (!reaches(stage, 0).ok) hi = 0;
  while (hi - lo > 50) {
    const mid = (lo + hi) / 2;
    const r = reaches(stage, mid);
    if (r.ok) {
      lo = mid;
      best = r;
    } else hi = mid;
  }
  return { stage, payload: lo, propellant: best.prop, tliDuration: best.tli, thrustToWeight: stage.engine.thrust / (stage.engineMass * G0) };
}

/** Liftoff thrust-to-weight with and without the boosters (sea level, full throttle). */
export function liftoffThrustToWeight() {
  const core = S.RS25_COUNT * S.RS25_F_SL;
  const boosters = 2 * S.SRB_F_LAUNCH_SL;
  const full = S.LIFTOFF_MASS * G0;
  const noBoosters = (S.LIFTOFF_MASS - 2 * S.SRB_GROSS) * G0;
  return { withBoosters: (core + boosters) / full, coreOnly: core / noBoosters };
}

/** RS-25 thrust-to-weight for comparison: 2,279 kN on a 3.5 t engine. */
export const RS25_THRUST_TO_WEIGHT = S.RS25_F_VAC / (3_500 * G0);
