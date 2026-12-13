// Breaking a satellite: NASA's standard breakup model (Johnson, Krisko, Liou & Anz-Meador, 2001) for a catastrophic
// collision. It gives how many fragments of each size come out, how much area each has for its mass, and how fast
// each leaves; each fragment then flies its own orbit, and the thin air at its height slowly pulls it down.
import { meanFromState, fromKeplerian, stateAt, RE_KM, MU, type MeanOrbit } from './orbits.ts';

export const MIN_SIZE_M = 0.1; // the smallest fragment the radars routinely track
export const IMPACTOR_KG = 10;
export const IMPACT_SPEED_KMS = 10;

/** Fragments larger than a size: N = 0.1 M^0.75 Lc^−1.71, with M the model's mass parameter (kg). */
export const fragmentCount = (massKg: number, sizeM = MIN_SIZE_M) => 0.1 * massKg ** 0.75 * sizeM ** -1.71;

/**
 * The model's mass parameter for a hit. Above 40 J per gram of target the collision is catastrophic and both objects
 * break up (M is their total mass); below it only the impactor and a crater's worth of target do (M is the impactor's
 * mass in kg times the square of the speed in km/s: Krisko, Orbital Debris Quarterly News 15(4), 2011).
 */
export function collisionMass(targetKg: number, impactorKg = IMPACTOR_KG, speedKms = IMPACT_SPEED_KMS) {
  const joulesPerGram = (0.5 * impactorKg * (speedKms * 1000) ** 2) / (targetKg * 1000);
  return joulesPerGram >= 40 ? { mass: targetKg + impactorKg, catastrophic: true } : { mass: impactorKg * speedKms ** 2, catastrophic: false };
}

export interface Fragment { orbit: MeanOrbit; areaToMass: number; sizeM: number }

const normal = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const ramp = (x: number, x0: number, x1: number, y0: number, y1: number) => (x <= x0 ? y0 : x >= x1 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));

/** log10 of area-to-mass (m²/kg) for a spacecraft fragment of a size: the model's two-peaked distribution above 11 cm. */
function areaToMassExponent(sizeM: number, random: () => number): number {
  const l = Math.log10(sizeM);
  const alpha = ramp(l, -1.95, 0.55, 0, 1);
  const mu1 = ramp(l, -1.1, 0, -0.6, -0.95), sigma1 = ramp(l, -1.3, -0.3, 0.1, 0.3);
  const mu2 = ramp(l, -0.7, -0.1, -1.2, -2.0), sigma2 = ramp(l, -0.5, -0.3, 0.5, 0.3);
  return random() < alpha ? mu1 + sigma1 * normal(random) : mu2 + sigma2 * normal(random);
}

/** Breaks the object on an orbit at a time. Returns the fragments still in orbit. */
export function breakup(parent: MeanOrbit, ms: number, massKg: number, random: () => number = Math.random, cap = 4000): { fragments: Fragment[]; produced: number; catastrophic: boolean } {
  const { mass, catastrophic } = collisionMass(massKg);
  const produced = Math.floor(fragmentCount(mass));
  const state = stateAt(parent, ms), r = state.r.map(c => c * RE_KM), v = state.v;
  const fragments: Fragment[] = [];
  for (let k = 0; k < Math.min(produced, cap); k++) {
    // Sizes follow the power law above 10 cm (inverse transform of N ∝ Lc^−1.71), up to 2 m.
    const sizeM = Math.min(2, MIN_SIZE_M * (1 - random()) ** (-1 / 1.71));
    const chi = areaToMassExponent(sizeM, random);
    // Ejection speed: log10(Δv in m/s) is normal with mean 0.9 χ + 2.9 and deviation 0.4, in a random direction.
    const dv = 10 ** (0.9 * chi + 2.9 + 0.4 * normal(random)) / 1000;
    const z = 2 * random() - 1, phi = 2 * Math.PI * random(), s = Math.sqrt(1 - z * z);
    const orbit = meanFromState(r, [v[0] + dv * s * Math.cos(phi), v[1] + dv * s * Math.sin(phi), v[2] + dv * z], ms);
    // Pieces thrown into an orbit that dips into the air come down within a few revolutions: they never join the cloud.
    if (orbit && orbit.a * (1 - orbit.e) * RE_KM - RE_KM >= REENTRY_KM) fragments.push({ orbit, areaToMass: 10 ** chi, sizeM });
  }
  return { fragments, produced, catastrophic };
}

// Exponential atmosphere (Vallado, Fundamentals of Astrodynamics, table 8-4, from CIRA-72): base altitude (km),
// density there (kg/m³), scale height (km). Real density swings several times with the Sun's activity.
const ATMOSPHERE: [number, number, number][] = [
  [100, 5.297e-7, 5.877], [110, 9.661e-8, 7.263], [120, 2.438e-8, 9.473], [130, 8.484e-9, 12.636], [140, 3.845e-9, 16.149],
  [150, 2.070e-9, 22.523], [180, 5.464e-10, 29.740], [200, 2.789e-10, 37.105], [250, 7.248e-11, 45.546], [300, 2.418e-11, 53.628],
  [350, 9.518e-12, 53.298], [400, 3.725e-12, 58.515], [450, 1.585e-12, 60.828], [500, 6.967e-13, 63.822], [600, 1.454e-13, 71.835],
  [700, 3.614e-14, 88.667], [800, 1.170e-14, 124.64], [900, 5.245e-15, 181.05], [1000, 3.019e-15, 268.0],
];
export function airDensity(altitudeKm: number): number {
  if (altitudeKm > 1100) return 0;
  let row = ATMOSPHERE[0];
  for (const candidate of ATMOSPHERE) if (altitudeKm >= candidate[0]) row = candidate;
  return row[1] * Math.exp(-(altitudeKm - row[0]) / row[2]);
}

export const REENTRY_KM = 180; // below this a fragment is down within hours

/**
 * Lowers a fragment's orbit by the drag over an interval (s), keeping its place along the orbit. Uses the density at
 * perigee, where most of the drag happens; returns null once it has come down.
 */
export function decay(f: Fragment, ms: number, seconds: number): Fragment | null {
  const o = f.orbit, aKm = o.a * RE_KM, perigee = aKm * (1 - o.e) - RE_KM;
  if (perigee < REENTRY_KM) return null;
  const rate = Math.sqrt(MU * aKm) * airDensity(perigee) * 2.2 * f.areaToMass * 1000; // km/s, Cd = 2.2
  if (rate * seconds < 1e-4) return f;
  const t = (ms - o.epochMs) / 60000;
  const newA = aKm - rate * seconds;
  // Drag circularises: the apogee drops while the perigee barely moves.
  const newE = Math.max(0, 1 - (perigee + RE_KM) / newA);
  if (newA - RE_KM < REENTRY_KM) return null;
  const orbit = fromKeplerian(ms, newA, newE, o.i, o.raan + o.raanDot * t, o.argp + o.argpDot * t, o.m + o.mDot * t);
  return { ...f, orbit };
}
