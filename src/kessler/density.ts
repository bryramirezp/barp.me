// How crowded a shell of space is, with the kinetic-gas ("particle in a box") model that NASA's and ESA's debris
// environment models start from: objects spread evenly through a shell meet each other at a rate set by their density,
// their size and how fast they cross.
import { RE_KM, solveKepler, type MeanOrbit } from './orbits.ts';

export const BIN_KM = 10;
export const MIN_KM = 150;
export const MAX_KM = 2050;
export const BINS = (MAX_KM - MIN_KM) / BIN_KM;
export const binOf = (altitudeKm: number) => Math.floor((altitudeKm - MIN_KM) / BIN_KM);
export const binFloor = (b: number) => MIN_KM + b * BIN_KM;

/** Volume of the shell between two altitudes, km³. */
export const shellVolume = (lowKm: number, highKm: number) => ((4 / 3) * Math.PI * ((RE_KM + highKm) ** 3 - (RE_KM + lowKm) ** 3));

/** Time-averaged number of objects in each 10 km shell: an eccentric orbit counts in every shell it crosses, for the share of its period it spends there. */
export function occupancy(orbits: MeanOrbit[], filter: (k: number) => boolean = () => true): Float64Array {
  const bins = new Float64Array(BINS), SAMPLES = 48;
  orbits.forEach((o, k) => {
    if (!filter(k)) return;
    if ((o.a * (1 - o.e) - 1) * RE_KM > MAX_KM) return;
    if (o.e < 0.002) { const b = binOf((o.a - 1) * RE_KM); if (b >= 0 && b < BINS) bins[b] += 1; return; }
    for (let s = 0; s < SAMPLES; s++) {
      const E = solveKepler(((s + 0.5) / SAMPLES) * 2 * Math.PI, o.e);
      const b = binOf((o.a * (1 - o.e * Math.cos(E)) - 1) * RE_KM);
      if (b >= 0 && b < BINS) bins[b] += 1 / SAMPLES;
    }
  });
  return bins;
}

export const V_REL_KMS = 10; // mean crossing speed in low orbit, used unless a measured one is passed

/** Pairs passing within d km of each other per day among n objects spread through a shell of the given volume. */
export const encountersPerDay = (n: number, volumeKm3: number, dKm: number, vKms = V_REL_KMS) => (0.5 * n * n * Math.PI * dKm * dKm * vKms * 86400) / volumeKm3;

/** Encounters per day between two populations sharing a shell (each pair counted once). */
export const crossEncountersPerDay = (n1: number, n2: number, volumeKm3: number, dKm: number, vKms = V_REL_KMS) => (n1 * n2 * Math.PI * dKm * dKm * vKms * 86400) / volumeKm3;
