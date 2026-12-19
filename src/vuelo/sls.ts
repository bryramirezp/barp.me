// SLS Block 1 as flown on Artemis I. Masses in kg, forces in N. Sources: scripts/vuelo/SIM-SPEC.md.
// Anything marked ASSUMPTION is a calibration knob: it is not published and the page shows it as such.

import { G0, P0 } from './consts.ts';

// ---------- solid rocket boosters (each) ----------
export const SRB_GROSS = 726_000; // Reference Guide 2022
export const SRB_EMPTY = 99_300;
export const SRB_PROP = SRB_GROSS - SRB_EMPTY;
export const SRB_ISP_VAC = 269; // s, gap filler (Wikipedia)
export const SRB_F_MAX = 16_014_000; // 3.6 Mlbf maximum
export const SRB_F_LAUNCH_SL = 14_679_000; // 3.3 Mlbf at launch
export const SRB_EXIT_AREA = 11.3; // m², from the 3.8 m nozzle exit of the Tornillo model (ASSUMPTION)
export const SRB_SEP = 132; // s after liftoff: T+2:12, the 50 psi separation cue after the ~126 s burn

// ASSUMPTION: shape of the vacuum thrust curve (fraction of the maximum), anchored on the published launch thrust,
// maximum, burn time and separation; the bucket around 45-75 s is the usual grain design for max-Q. It is scaled
// below so the area under it is exactly the propellant's total impulse.
const SRB_SHAPE: [number, number][] = [
  [0, (SRB_F_LAUNCH_SL + P0 * SRB_EXIT_AREA) / SRB_F_MAX], [5, 1], [20, 1], [45, 0.86], [60, 0.82], [75, 0.86], [95, 0.84],
  [110, 0.7], [118, 0.45], [124, 0.15], [128, 0.04], [SRB_SEP, 0],
];
const shapeAt = (t: number) => {
  if (t <= 0) return SRB_SHAPE[0][1];
  for (let i = 1; i < SRB_SHAPE.length; i++) {
    const [t1, f1] = SRB_SHAPE[i];
    if (t <= t1) {
      const [t0, f0] = SRB_SHAPE[i - 1];
      return f0 + ((f1 - f0) * (t - t0)) / (t1 - t0);
    }
  }
  return 0;
};
let shapeArea = 0;
for (let i = 1; i < SRB_SHAPE.length; i++) shapeArea += ((SRB_SHAPE[i][1] + SRB_SHAPE[i - 1][1]) / 2) * (SRB_SHAPE[i][0] - SRB_SHAPE[i - 1][0]);
const SRB_IMPULSE = SRB_PROP * SRB_ISP_VAC * G0;
const SRB_SCALE = SRB_IMPULSE / (shapeArea * SRB_F_MAX);

/** Vacuum thrust of one booster t seconds after ignition (liftoff). */
export const srbThrustVac = (t: number) => (t < 0 || t >= SRB_SEP ? 0 : shapeAt(t) * SRB_F_MAX * SRB_SCALE);
/** Mass flow of one booster: thrust over effective exhaust speed, so the propellant runs out exactly at separation. */
export const srbMassFlow = (t: number) => srbThrustVac(t) / (SRB_ISP_VAC * G0);

// ---------- core stage ----------
export const CORE_PROP_LOADED = 143_800 + 843_700; // LH2 + LOX
export const CORE_GROSS = 1_088_000;
export const CORE_DRY = CORE_GROSS - CORE_PROP_LOADED; // includes the four engines
// ASSUMPTION: the RS-25s start 6.36 s before liftoff and ramp up; the propellant they burn on the pad (~8 t) is gone
// at T0. This also brings the stack to the published 2,603 t.
export const CORE_PROP_PAD = 8_000;

export const RS25_COUNT = 4;
export const RS25_F_VAC = 2_279_000; // at 109 %
export const RS25_F_SL = 1_852_000; // at launch
export const RS25_ISP_VAC = 452.3;
export const RS25_EXIT_AREA = (RS25_F_VAC - RS25_F_SL) / P0; // ≈ 4.2 m², from the two thrusts
export const RS25_MIN_THROTTLE = 67 / 109; // fraction of the 109 % level

// ---------- upper elements ----------
export const LVSA = 4_500;
export const ICPS_GROSS = 32_700;
export const ICPS_DRY = 3_700;
export const ICPS_PROP = ICPS_GROSS - ICPS_DRY;
export const RL10_F = 110_000;
export const RL10_ISP = 465.5;
export const OSA = 800;
export const ORION_GROSS = 35_380; // with LAS and fairings
export const LAS = 7_711;
export const SM_FAIRINGS = 454;
export const ORION_AFTER_TLI = 26_536;

export const LIFTOFF_MASS = 2 * SRB_GROSS + CORE_GROSS - CORE_PROP_PAD + LVSA + ICPS_GROSS + OSA + ORION_GROSS;

// ---------- aerodynamics (ASSUMPTION: Saturn-V-like drag curve for a clustered stack) ----------
const CD: [number, number][] = [
  [0, 0.3], [0.6, 0.32], [0.8, 0.38], [0.95, 0.55], [1.1, 0.7], [1.3, 0.68], [1.6, 0.6], [2, 0.52], [3, 0.4], [4, 0.34], [6, 0.3], [10, 0.28],
];
export function dragCoefficient(mach: number): number {
  if (mach <= CD[0][0]) return CD[0][1];
  for (let i = 1; i < CD.length; i++) {
    if (mach <= CD[i][0]) {
      const [m0, c0] = CD[i - 1];
      const [m1, c1] = CD[i];
      return c0 + ((c1 - c0) * (mach - m0)) / (m1 - m0);
    }
  }
  return CD[CD.length - 1][1];
}
const circle = (d: number) => (Math.PI * d * d) / 4;
export const AREA_STACK = circle(8.4) + 2 * circle(3.71); // ≈ 77 m²
export const AREA_CORE = circle(8.4);

// ---------- events (Artemis I timeline, Wikipedia; T0 = 06:47:44 UTC) ----------
export const LIFTOFF_UTC = new Date(Date.UTC(2022, 10, 16, 6, 47, 44));
export const PAD = { lat: 28.6272, lon: -80.6208 }; // LC-39B, degrees
export const T_FAIRINGS = 191; // 06:50:55
export const T_LAS = 196; // 06:51:00
export const CORE_SEP_DELAY = 12; // MECO 06:55:47 → separation 06:55:59
