// U.S. Standard Atmosphere 1976, 0–86 km: seven layers of constant temperature gradient over geopotential height.
// Above 86 km the density follows the exponential model tabulated by Vallado (Fundamentals of Astrodynamics and
// Applications, table 8-4), which is what trajectory tools use where the 1976 tables thin out.

import { G0, P0 } from './consts.ts';

const R_AIR = 287.05287; // J/(kg·K), specific gas constant of air (1976)
const GAMMA = 1.4;
const R0 = 6356766; // m, effective Earth radius used by the 1976 model for geopotential height

// Base geopotential height (m), base temperature (K), lapse rate (K/m), base pressure (Pa).
const LAYERS: [number, number, number, number][] = [];
{
  const bases = [0, 11000, 20000, 32000, 47000, 51000, 71000];
  const lapses = [-0.0065, 0, 0.001, 0.0028, 0, -0.0028, -0.002];
  let T = 288.15;
  let p = P0;
  for (let i = 0; i < bases.length; i++) {
    LAYERS.push([bases[i], T, lapses[i], p]);
    const top = i + 1 < bases.length ? bases[i + 1] : 84852;
    const dh = top - bases[i];
    const L = lapses[i];
    const T1 = T + L * dh;
    p = L === 0 ? p * Math.exp((-G0 * dh) / (R_AIR * T)) : p * Math.pow(T1 / T, -G0 / (R_AIR * L));
    T = T1;
  }
}

// Vallado table 8-4: base altitude (km), nominal density (kg/m³), scale height (km).
const EXPO: [number, number, number][] = [
  [86, 6.958e-6, 5.5], [90, 3.396e-6, 5.382], [100, 5.297e-7, 5.877], [110, 9.661e-8, 7.263], [120, 2.438e-8, 9.473],
  [130, 8.484e-9, 12.636], [140, 3.845e-9, 16.149], [150, 2.07e-9, 22.523], [180, 5.464e-10, 29.74],
  [200, 2.789e-10, 37.105], [250, 7.248e-11, 45.546], [300, 2.418e-11, 53.628], [350, 9.518e-12, 53.298],
  [400, 3.725e-12, 58.515], [450, 1.585e-12, 60.828], [500, 6.967e-13, 63.822], [600, 1.454e-13, 71.835],
  [700, 3.614e-14, 88.667], [800, 1.17e-14, 124.64], [900, 5.245e-15, 181.05], [1000, 3.019e-15, 268],
];

export interface Air {
  /** Temperature, K */ T: number;
  /** Pressure, Pa */ p: number;
  /** Density, kg/m³ */ rho: number;
  /** Speed of sound, m/s */ a: number;
}

/** Air at a geometric altitude above the reference sphere, in metres. Vacuum above 1,000 km. */
export function atmosphere(z: number): Air {
  if (z < 0) z = 0;
  if (z <= 86000) {
    const h = (R0 * z) / (R0 + z); // geopotential height
    let i = LAYERS.length - 1;
    while (i > 0 && h < LAYERS[i][0]) i--;
    const [hb, Tb, L, pb] = LAYERS[i];
    const T = Tb + L * (h - hb);
    const p = L === 0 ? pb * Math.exp((-G0 * (h - hb)) / (R_AIR * Tb)) : pb * Math.pow(T / Tb, -G0 / (R_AIR * L));
    return { T, p, rho: p / (R_AIR * T), a: Math.sqrt(GAMMA * R_AIR * T) };
  }
  const km = z / 1000;
  if (km >= 1000) return { T: 1000, p: 0, rho: 0, a: 300 };
  let i = EXPO.length - 1;
  while (i > 0 && km < EXPO[i][0]) i--;
  const [h0, rho0, H] = EXPO[i];
  const rho = rho0 * Math.exp(-(km - h0) / H);
  const T = 186.87; // the 1976 value at 86 km; only used for the speed of sound up here, where drag is negligible
  return { T, p: rho * R_AIR * T, rho, a: Math.sqrt(GAMMA * R_AIR * T) };
}

/** Geometric altitude for a 1976 table entry given in geopotential metres (used by the tests). */
export const geometricFromGeopotential = (h: number) => (R0 * h) / (R0 - h);
