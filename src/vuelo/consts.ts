// Physical constants, SI units (m, kg, s). Sources in scripts/vuelo/SIM-SPEC.md.

export const MU_EARTH = 3.986004418e14; // m³/s², WGS84
export const R_EARTH = 6378137; // m, WGS84 equatorial radius
export const J2 = 1.08263e-3; // EGM96
export const OMEGA_EARTH = 7.2921159e-5; // rad/s
export const MU_MOON = 4.9028e12; // m³/s², DE440
export const R_MOON = 1737400; // m
export const MU_SUN = 1.32712440018e20; // m³/s², DE440
export const G0 = 9.80665; // m/s², standard gravity
export const P0 = 101325; // Pa, sea-level pressure (US 1976)
export const DEG = Math.PI / 180;
