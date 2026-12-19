// Numerics for Caminos: random numbers, the normal distribution, the exact
// heat-kernel solution, a finite-difference reference solver and Black–Scholes.

/** mulberry32: a small, fast, seedable 32-bit generator. Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal samples by the Box–Muller transform. */
export class Normal {
  private spare = NaN;
  constructor(private readonly rand: () => number) {}
  next(): number {
    if (!Number.isNaN(this.spare)) {
      const s = this.spare;
      this.spare = NaN;
      return s;
    }
    let u = 0;
    while (u === 0) u = this.rand();
    const v = this.rand();
    const r = Math.sqrt(-2 * Math.log(u));
    this.spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  }
}

/**
 * Complementary error function by the Chebyshev fit of Numerical Recipes (erfcc),
 * fractional error below 1.2e-7: far below the Monte Carlo errors shown.
 */
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/** Standard normal cumulative distribution function Φ. */
export function Phi(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

/** The drawn starting temperature: CELLS cells of width CW covering [X0, X1], zero outside. */
export const X0 = -4;
export const X1 = 4;
export const CELLS = 400;
export const CW = (X1 - X0) / CELLS;

export function psiAt(psi: Float64Array, x: number): number {
  const j = Math.floor((x - X0) / CW);
  return j >= 0 && j < CELLS ? psi[j] : 0;
}

/**
 * Exact solution of ∂u/∂t = ½ ∂²u/∂x² on the whole line for a piecewise-constant
 * start: u(x, t) = Σ ψ_j [Φ((b_j − x)/√t) − Φ((a_j − x)/√t)].
 */
export function heatExact(psi: Float64Array, x: number, t: number): number {
  const s = Math.sqrt(t);
  let u = 0;
  let prev = Phi((X0 - x) / s);
  for (let j = 0; j < CELLS; j++) {
    const next = Phi((X0 + (j + 1) * CW - x) / s);
    u += psi[j] * (next - prev);
    prev = next;
  }
  return u;
}

/** Finite-difference grid: wide enough that its edges never matter over the times shown. */
export const FD = { x0: -7, x1: 7, dx: 0.02 } as const;
export const FD_N = Math.round((FD.x1 - FD.x0) / FD.dx) + 1;
const FD_DT = 0.4 * FD.dx * FD.dx;

/** ψ on the FD grid points. Grid points inside [X0, X1] fall on cell edges: average the two cells. */
export function psiOnGrid(psi: Float64Array): Float64Array {
  const g = new Float64Array(FD_N);
  for (let i = 0; i < FD_N; i++) {
    const x = FD.x0 + i * FD.dx;
    const j = Math.round((x - X0) / CW);
    const left = j - 1 >= 0 && j - 1 < CELLS ? psi[j - 1] : 0;
    const right = j >= 0 && j < CELLS ? psi[j] : 0;
    g[i] = 0.5 * (left + right);
  }
  return g;
}

export function vOnGrid(V: (x: number) => number): Float64Array {
  const g = new Float64Array(FD_N);
  for (let i = 0; i < FD_N; i++) g[i] = V(FD.x0 + i * FD.dx);
  return g;
}

function fdStep(u: Float64Array, w: Float64Array, v: Float64Array, dt: number): void {
  const k = (0.5 * dt) / (FD.dx * FD.dx);
  w[0] = 0;
  w[FD_N - 1] = 0;
  for (let i = 1; i < FD_N - 1; i++) {
    w[i] = u[i] + k * (u[i + 1] - 2 * u[i] + u[i - 1]) - dt * v[i] * u[i];
  }
}

/**
 * Explicit finite differences for ∂u/∂t = ½ ∂²u/∂x² − V u, u(x, 0) = ψ.
 * Records `rows` snapshots at t = T·(k+0.5)/rows, sampled at the CELLS+1 grid points of [X0, X1].
 */
export function fdField(psiG: Float64Array, vG: Float64Array, T: number, rows: number): Float32Array {
  const cols = CELLS + 1;
  const out = new Float32Array(rows * cols);
  const i0 = Math.round((X0 - FD.x0) / FD.dx);
  let u = Float64Array.from(psiG);
  let w = new Float64Array(FD_N);
  let t = 0;
  for (let r = 0; r < rows; r++) {
    const target = (T * (r + 0.5)) / rows;
    while (t < target - 1e-12) {
      const dt = Math.min(FD_DT, target - t);
      fdStep(u, w, vG, dt);
      [u, w] = [w, u];
      t += dt;
    }
    out.set(u.subarray(i0, i0 + cols), r * cols);
  }
  return out;
}

/** The same scheme run to exactly time t, read at x by linear interpolation. */
export function fdAt(psiG: Float64Array, vG: Float64Array, x: number, t: number): number {
  let u = Float64Array.from(psiG);
  let w = new Float64Array(FD_N);
  let s = 0;
  while (s < t - 1e-12) {
    const dt = Math.min(FD_DT, t - s);
    fdStep(u, w, vG, dt);
    [u, w] = [w, u];
    s += dt;
  }
  const f = (x - FD.x0) / FD.dx;
  const i = Math.floor(f);
  const a = f - i;
  return (1 - a) * u[i] + a * u[i + 1];
}

/** Black–Scholes price of a European call. */
export function bsCall(S: number, K: number, r: number, sigma: number, T: number): number {
  const sq = sigma * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / sq;
  const d2 = d1 - sq;
  return S * Phi(d1) - K * Math.exp(-r * T) * Phi(d2);
}
