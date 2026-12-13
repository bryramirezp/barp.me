// The future of low orbit, year by year: a source–sink model by altitude shells, after MIT's MOCAT (D'Ambrosio, Lifson &
// Linares 2022, arXiv 2206.05345). Satellites are launched into shells and retire after their working life; the ones
// whose disposal fails are left as derelicts. Objects sharing a shell collide at the kinetic-gas rate, each collision
// breaks up by NASA's standard breakup model and its fragments land in the shells its own sampled orbits reach. The air
// pulls derelicts and fragments down a shell at a time, faster when the Sun is active.
import { airDensity, collisionMass, fragmentCount } from './breakup.ts';
import { RE_KM } from './orbits.ts';
import { shellVolume } from './density.ts';

export const SHELL_KM = 20;
export const LOW_KM = 200;
export const HIGH_KM = 2000;
export const SHELLS = (HIGH_KM - LOW_KM) / SHELL_KM;
export const shellOf = (altitudeKm: number) => Math.floor((altitudeKm - LOW_KM) / SHELL_KM);
export const shellMid = (s: number) => LOW_KM + (s + 0.5) * SHELL_KM;
export const STEP_YEARS = 1 / 12;
const SECONDS_PER_YEAR = 365.25 * 86400;
const MU_SI = 3.986004418e14;
const V_KMS = 10; // mean crossing speed, as MOCAT
const LC_M = 0.1; // smallest fragment counted

// The three kinds of object. MOCAT uses one average satellite (223 kg, 1.741 m²) for both working and dead ones; here
// they follow today's catalogue instead, as the rest of Kessler does: masses as assumed for breaking a satellite (800 kg
// a Starlink, 1 000 kg another satellite, 1 500 kg a rocket body) weighted by how many of each are up, and areas from
// the median radar cross-section SATCAT lists for working payloads, dead payloads and rocket bodies in low orbit. Debris
// is MOCAT's average piece of 10 cm or more.
const disc = (areaM2: number) => Math.sqrt(areaM2 / Math.PI);
export const ACTIVE = { massKg: 870, areaM2: 1.51, radiusM: disc(1.51) };
export const DERELICT = { massKg: 1230, areaM2: 2.68, radiusM: disc(2.68) };
export const DEBRIS = { massKg: 0.64, radiusM: 0.18 / 2 };
const CD = 2.2;
export const DERELICT_B = (CD * DERELICT.areaM2) / DERELICT.massKg; // m²/kg

/** Data the model starts from, built by scripts/kessler/build-future.ts from the catalogue and SATCAT. */
export interface FutureData {
  startYear: number;
  /** Per shell, time-averaged, from the catalogue today: working satellites, derelicts (dead satellites and rocket bodies), debris. */
  start: { active: number[]; derelict: number[]; debris: number[] };
  /** Per shell and year, measured over the last two years: payloads now working there, rocket bodies left there. */
  launches: { payloads: number[]; rockets: number[]; windowYears: number };
  /** Ballistic coefficient (Cd·A/m, m²/kg) of each debris class: the breakup model's area-to-mass spread, in quartiles. */
  classB: number[];
  /** kernel[src]: pairs of (dst · classes + c, share): of a breakup's fragments in shell src, the share in shell dst, class c. */
  kernel: number[][];
  /** Share of the debris in each class for the debris already up (the kernel's average). */
  classShare: number[];
}

export interface Scenario {
  /** Satellites launched per year into each shell, as a function of the year. */
  launches: (year: number, shell: number) => number;
  /** Rocket bodies left per year in each shell. */
  rockets: (year: number, shell: number) => number;
  /** Share of retiring satellites that are disposed of (MOCAT: 95 %). */
  disposal: number;
}

export interface Params {
  lifetimeYears: number; // MOCAT Δt
  alpha: number; // share of collisions with derelicts or debris an active satellite fails to avoid
  alphaActive: number; // share of collisions with other active satellites it fails to avoid
  delta: number; // disabling (sub-10 cm) to lethal debris ratio
  solar: number; // strength of the solar cycle on air density, fitted to the decay of real debris clouds
}

export const MOCAT: Params = { lifetimeYears: 5, alpha: 0.2, alphaActive: 0.01, delta: 10, solar: 1 };

/** Solar activity between 0 (minimum) and 1 (maximum): an 11-year cycle with minima in Dec 2008 and Dec 2019. */
export const solarPhase = (year: number) => 0.5 * (1 - Math.cos((2 * Math.PI * (year - 2008.96)) / 11));

/** Air density at a height in a year: the CIRA-72 mean, raised at solar maximum and lowered at minimum, more so higher up. */
export const densityAt = (altitudeKm: number, year: number, solar: number) =>
  airDensity(altitudeKm) * Math.exp(solar * (altitudeKm / 1000) * (2 * solarPhase(year) - 1));

/** Share of a shell's objects of a ballistic coefficient that sink to the shell below per year. */
export function sinkRate(shell: number, year: number, b: number, solar: number): number {
  const h = shellMid(shell);
  const speed = densityAt(h, year, solar) * b * Math.sqrt(MU_SI * (RE_KM + h) * 1000); // m/s of semi-major axis lost
  return (speed * SECONDS_PER_YEAR) / 1000 / SHELL_KM;
}

const VOLUME = Array.from({ length: SHELLS }, (_, s) => shellVolume(LOW_KM + s * SHELL_KM, LOW_KM + (s + 1) * SHELL_KM));
/** Collisions per year per pair of objects in a shell with these radii (m): π v (r₁ + r₂)² / V. */
const pairRate = (s: number, r1: number, r2: number) => (Math.PI * V_KMS * SECONDS_PER_YEAR * ((r1 + r2) / 1000) ** 2) / VOLUME[s];

/** A collision between two kinds by the breakup model's 40 J/g rule: whether it is catastrophic, and its fragments of 10 cm or more. */
function hit(m1: number, m2: number) {
  const { mass, catastrophic } = collisionMass(Math.max(m1, m2), Math.min(m1, m2), V_KMS);
  return { catastrophic, fragments: fragmentCount(mass, LC_M) };
}
export const HITS = {
  activeActive: hit(ACTIVE.massKg, ACTIVE.massKg), activeDerelict: hit(ACTIVE.massKg, DERELICT.massKg), derelictDerelict: hit(DERELICT.massKg, DERELICT.massKg),
  activeDebris: hit(ACTIVE.massKg, DEBRIS.massKg), derelictDebris: hit(DERELICT.massKg, DEBRIS.massKg), debrisDebris: hit(DEBRIS.massKg, DEBRIS.massKg),
};

export interface State { year: number; active: Float64Array; derelict: Float64Array; debris: Float64Array[] }
export interface YearRecord {
  year: number;
  active: number; derelict: number; debris: number;
  collisions: number; // collisions between tracked objects during the year
  activeLost: number; // working satellites destroyed or disabled during the year
  perShell: { active: Float32Array; derelict: Float32Array; debris: Float32Array };
}

export function initialState(data: FutureData): State {
  return {
    year: data.startYear,
    active: Float64Array.from(data.start.active),
    derelict: Float64Array.from(data.start.derelict),
    debris: data.classB.map((_, c) => Float64Array.from(data.start.debris, n => n * data.classShare[c])),
  };
}

const total = (a: Float64Array) => a.reduce((s, x) => s + x, 0);
const debrisTotal = (st: State) => st.debris.reduce((s, a) => s + total(a), 0);
export const cloneState = (st: State): State => ({ year: st.year, active: st.active.slice(), derelict: st.derelict.slice(), debris: st.debris.map(a => a.slice()) });

/**
 * Advances the state by one step; returns the collisions and the working satellites lost in it. A step in which
 * collisions would take more than a fifth of some population is split in two, so a runaway stays finite.
 */
export function step(st: State, data: FutureData, scenario: Scenario | null, p: Params, dt = STEP_YEARS, depth = 0): { collisions: number; activeLost: number } {
  if (depth < 14 && collisionShare(st, data, p, dt) > 0.2) {
    const a = step(st, data, scenario, p, dt / 2, depth + 1), b = step(st, data, scenario, p, dt / 2, depth + 1);
    return { collisions: a.collisions + b.collisions, activeLost: a.activeLost + b.activeLost };
  }
  const classes = data.classB.length;
  const year = st.year + dt / 2;
  let collisions = 0, activeLost = 0;
  const born = new Float64Array(SHELLS * classes); // fragments made this step, by destination
  for (let s = 0; s < SHELLS; s++) {
    // Launches and retirement.
    if (scenario) {
      st.active[s] += scenario.launches(year, s) * dt;
      st.derelict[s] += scenario.rockets(year, s) * dt;
    }
    const retiring = (st.active[s] * dt) / p.lifetimeYears;
    st.active[s] -= retiring;
    st.derelict[s] += retiring * (1 - (scenario ? scenario.disposal : 0.95));
    // Collisions, from the populations at the start of the step.
    const c = collisionsIn(s, st, classes, p, dt);
    const { S, D, N } = c;
    const lostS = Math.min(S, 2 * c.ss + c.sd + c.sn + c.disabled);
    const scaleS = lostS > 0 ? lostS / (2 * c.ss + c.sd + c.sn + c.disabled) : 0;
    st.active[s] = S - lostS;
    // Working satellites hit by small debris, or by a tracked piece without shattering, stay up as derelicts.
    const disabledNow = (c.disabled + (HITS.activeDebris.catastrophic ? 0 : c.sn)) * scaleS;
    const derelictsBroken = c.sd + 2 * c.dd + (HITS.derelictDebris.catastrophic ? c.dn : 0);
    st.derelict[s] = Math.max(0, D + disabledNow - derelictsBroken);
    const debrisUsed = c.sn + c.dn + 2 * c.nn; // the piece that hits is destroyed either way
    const keep = N > 0 ? Math.max(0, 1 - debrisUsed / N) : 1;
    for (let k = 0; k < classes; k++) st.debris[k][s] *= keep;
    activeLost += lostS;
    collisions += c.ss + c.sd + c.sn + c.dd + c.dn + c.nn;
    const made = c.ss * HITS.activeActive.fragments + c.sd * HITS.activeDerelict.fragments + c.dd * HITS.derelictDerelict.fragments
      + c.sn * HITS.activeDebris.fragments + c.dn * HITS.derelictDebris.fragments + c.nn * HITS.debrisDebris.fragments;
    if (made > 0) { const row = data.kernel[s]; for (let k = 0; k < row.length; k += 2) born[row[k]] += made * row[k + 1]; }
  }
  for (let s = 0; s < SHELLS; s++) for (let k = 0; k < classes; k++) st.debris[k][s] += born[s * classes + k];
  // Drag, top down and implicit (stable for any step): what leaves a shell falls into the one below it.
  sink(st.derelict, DERELICT_B, year, p.solar, dt);
  st.debris.forEach((pop, k) => sink(pop, data.classB[k], year, p.solar, dt));
  st.year += dt;
  return { collisions, activeLost };
}

/** Expected collisions of each kind in a shell over a step (ss: between working satellites, sd, sn, dd, dn, nn). */
function collisionsIn(s: number, st: State, classes: number, p: Params, dt: number) {
  const S = st.active[s], D = st.derelict[s];
  let N = 0;
  for (let k = 0; k < classes; k++) N += st.debris[k][s];
  const rSS = pairRate(s, ACTIVE.radiusM, ACTIVE.radiusM), rSD = pairRate(s, ACTIVE.radiusM, DERELICT.radiusM), rDD = pairRate(s, DERELICT.radiusM, DERELICT.radiusM);
  const rSN = pairRate(s, ACTIVE.radiusM, DEBRIS.radiusM), rDN = pairRate(s, DERELICT.radiusM, DEBRIS.radiusM), rNN = pairRate(s, DEBRIS.radiusM, DEBRIS.radiusM);
  return {
    S, D, N,
    ss: 0.5 * S * S * rSS * p.alphaActive * dt, // between working satellites: almost all dodged
    sd: S * D * rSD * p.alpha * dt,
    sn: S * N * rSN * p.alpha * dt,
    disabled: S * N * rSN * p.delta * dt, // hits by pieces too small to track: the satellite dies but stays whole
    dd: 0.5 * D * D * rDD * dt,
    dn: D * N * rDN * dt,
    nn: 0.5 * N * N * rNN * dt,
  };
}

function collisionShare(st: State, data: FutureData, p: Params, dt: number): number {
  let worst = 0;
  for (let s = 0; s < SHELLS; s++) {
    const c = collisionsIn(s, st, data.classB.length, p, dt);
    if (c.S > 1) worst = Math.max(worst, (2 * c.ss + c.sd + c.sn + c.disabled) / c.S);
    if (c.D > 1) worst = Math.max(worst, (c.sd + 2 * c.dd + c.dn) / c.D);
    if (c.N > 1) worst = Math.max(worst, (c.sn + c.dn + 2 * c.nn) / c.N);
  }
  return worst;
}

function sink(pop: Float64Array, b: number, year: number, solar: number, dt: number) {
  let falling = 0;
  for (let s = SHELLS - 1; s >= 0; s--) {
    const k = sinkRate(s, year, b, solar);
    const n = (pop[s] + falling) / (1 + k * dt);
    falling = n * k * dt;
    pop[s] = n;
  }
}

/** Debris in one shell past which the model stops following it: the shell is gone, and the numbers mean nothing more. */
export const COLLAPSE = 1e7;
const collapsed = (st: State) => {
  for (let s = 0; s < SHELLS; s++) {
    let n = 0;
    for (const pop of st.debris) n += pop[s];
    if (!(n < COLLAPSE)) return true;
  }
  return false;
};

export interface Outcome {
  records: YearRecord[];
  /** The first year in which stopping every launch would no longer let the debris shrink over the next century. */
  noReturn: number | null;
  /** Growth of the debris over a century without launches, from each recorded year. */
  growth: number[];
  /** The year a shell passed the collapse line, if one did: the run stops there. */
  collapsedAt: number | null;
}

/** Runs a scenario year by year to an end year, with the no-return test for every year. */
export function project(data: FutureData, scenario: Scenario, p: Params, endYear: number): Outcome {
  const st = initialState(data);
  const records: YearRecord[] = [record(st, 0, 0)];
  const growth = [growthWithoutLaunches(data, st, scenario.disposal, p)];
  let collapsedAt: number | null = null;
  const steps = Math.round(1 / STEP_YEARS);
  while (st.year < endYear - 1e-6) {
    let collisions = 0, activeLost = 0;
    for (let k = 0; k < steps; k++) { const r = step(st, data, scenario, p); collisions += r.collisions; activeLost += r.activeLost; }
    if (collapsed(st)) { collapsedAt = Math.floor(st.year); break; }
    records.push(record(st, collisions, activeLost));
    growth.push(growthWithoutLaunches(data, st, scenario.disposal, p));
  }
  const first = growth.findIndex(g => g > 1);
  return { records, growth, noReturn: first >= 0 ? Math.floor(records[first].year) : null, collapsedAt };
}

function record(st: State, collisions: number, activeLost: number): YearRecord {
  const debris = new Float32Array(SHELLS);
  st.debris.forEach(pop => pop.forEach((n, s) => (debris[s] += n)));
  return {
    year: Math.round(st.year * 1000) / 1000, active: total(st.active), derelict: total(st.derelict), debris: debrisTotal(st),
    collisions, activeLost, perShell: { active: Float32Array.from(st.active), derelict: Float32Array.from(st.derelict), debris },
  };
}

/**
 * How much the debris would grow over a century if every launch stopped at this state: the satellites already up
 * still retire and are disposed of as planned. Above 1, the debris feeds itself.
 */
export function growthWithoutLaunches(data: FutureData, st: State, disposal: number, p: Params, years = 100): number {
  const branch = cloneState(st);
  const stop: Scenario = { launches: () => 0, rockets: () => 0, disposal };
  const before = debrisTotal(branch);
  const end = branch.year + years;
  while (branch.year < end - 1e-6) {
    step(branch, data, stop, p, 0.5);
    if (collapsed(branch)) return Infinity;
  }
  return debrisTotal(branch) / Math.max(1, before);
}
