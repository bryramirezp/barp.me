// CPU reference of Sonami's tsunami model, the same discretisation as the GPU shaders in solver-gpu.ts.
// Used to validate the model against historical arrival times and the GPU results against it.
//
// Linear long-wave (shallow-water) equations on the sphere (e.g. Imamura's TUNAMI-N1, Liu et al.'s COMCOT):
//   ∂η/∂t + 1/(R cosφ) [ ∂M/∂λ + ∂(N cosφ)/∂φ ] = 0
//   ∂M/∂t + g h/(R cosφ) ∂η/∂λ − f N = 0
//   ∂N/∂t + g h/R ∂η/∂φ + f M = 0
// η sea-surface elevation, M and N the depth-integrated volume fluxes (m²/s) east and north, h still-water depth,
// f = 2Ω sinφ. Staggered Arakawa C grid, leapfrog in time: η at cell centres, M on east faces, N on north faces.
// Land and the ±80° edges are reflecting walls (no flux through them).
import { COLS, ROWS, CELL_RAD, EARTH_RADIUS, GRAVITY, EARTH_ROTATION, LAT_SOUTH, CELL_DEG } from './grid.ts';

const RAD = Math.PI / 180;

export const ARRIVAL_THRESHOLD = 0.01; // m: the wave has arrived once the surface moves 1 cm

export class ReferenceSolver {
  readonly eta: Float32Array;
  M = new Float32Array(COLS * ROWS);
  N = new Float32Array(COLS * ROWS);
  private nextM = new Float32Array(COLS * ROWS);
  private nextN = new Float32Array(COLS * ROWS);
  readonly maxEta = new Float32Array(COLS * ROWS);
  readonly arrival = new Float32Array(COLS * ROWS).fill(-1);
  private readonly hM = new Float32Array(COLS * ROWS);
  private readonly hN = new Float32Array(COLS * ROWS);
  private readonly cosC = new Float64Array(ROWS);
  private readonly cosN = new Float64Array(ROWS);
  private readonly fC = new Float64Array(ROWS);
  private readonly fN = new Float64Array(ROWS);
  private readonly depth: Float32Array;
  readonly dt: number;
  time = 0;

  constructor(depth: Float32Array, eta0: Float32Array, dt: number) {
    this.depth = depth;
    this.dt = dt;
    this.eta = Float32Array.from(eta0);
    for (let j = 0; j < ROWS; j++) {
      const latC = LAT_SOUTH + (j + 0.5) * CELL_DEG, latN = LAT_SOUTH + (j + 1) * CELL_DEG;
      this.cosC[j] = Math.cos(latC * RAD); this.cosN[j] = Math.cos(latN * RAD);
      this.fC[j] = 2 * EARTH_ROTATION * Math.sin(latC * RAD); this.fN[j] = 2 * EARTH_ROTATION * Math.sin(latN * RAD);
      for (let i = 0; i < COLS; i++) {
        const c = j * COLS + i, east = j * COLS + (i + 1) % COLS, north = c + COLS;
        if (depth[c] > 0 && depth[east] > 0) this.hM[c] = 0.5 * (depth[c] + depth[east]);
        if (j < ROWS - 1 && depth[c] > 0 && depth[north] > 0) this.hN[c] = 0.5 * (depth[c] + depth[north]);
      }
    }
    for (let c = 0; c < this.eta.length; c++) {
      if (!depth[c]) this.eta[c] = 0;
      this.maxEta[c] = Math.max(0, this.eta[c]);
      if (Math.abs(this.eta[c]) >= ARRIVAL_THRESHOLD) this.arrival[c] = 0;
    }
  }

  step(): void {
    const { eta, M, N, depth, dt } = this;
    const dl = CELL_RAD, R = EARTH_RADIUS;
    // Continuity: new η from the fluxes.
    for (let j = 0; j < ROWS; j++) {
      const a = dt / (R * this.cosC[j] * dl);
      const cn = this.cosN[j], cs = j > 0 ? this.cosN[j - 1] : 0;
      for (let i = 0; i < COLS; i++) {
        const c = j * COLS + i;
        if (!depth[c]) continue;
        const west = j * COLS + (i + COLS - 1) % COLS;
        const south = j > 0 ? N[c - COLS] : 0;
        eta[c] -= a * ((M[c] - M[west]) + (N[c] * cn - south * cs));
      }
    }
    this.time += dt;
    for (let c = 0; c < eta.length; c++) {
      const e = eta[c];
      if (e > this.maxEta[c]) this.maxEta[c] = e;
      if (this.arrival[c] < 0 && Math.abs(e) >= ARRIVAL_THRESHOLD) this.arrival[c] = this.time;
    }
    // Momentum: new fluxes from the new η, Coriolis from the old fluxes.
    for (let j = 0; j < ROWS; j++) {
      const bx = GRAVITY * dt / (R * this.cosC[j] * dl), by = GRAVITY * dt / (R * dl);
      for (let i = 0; i < COLS; i++) {
        const c = j * COLS + i, ie = (i + 1) % COLS, iw = (i + COLS - 1) % COLS;
        const east = j * COLS + ie;
        const hm = this.hM[c];
        if (hm > 0) {
          const nbar = 0.25 * (N[c] + N[east] + (j > 0 ? N[c - COLS] + N[east - COLS] : 0));
          this.nextM[c] = M[c] - bx * hm * (eta[east] - eta[c]) + dt * this.fC[j] * nbar;
        } else this.nextM[c] = 0;
        const hn = this.hN[c];
        if (hn > 0) {
          const west = j * COLS + iw, north = c + COLS, northWest = west + COLS;
          const mbar = 0.25 * (M[c] + M[west] + M[north] + M[northWest]);
          this.nextN[c] = N[c] - by * hn * (eta[north] - eta[c]) - dt * this.fN[j] * mbar;
        } else this.nextN[c] = 0;
      }
    }
    [this.M, this.nextM] = [this.nextM, this.M];
    [this.N, this.nextN] = [this.nextN, this.N];
  }
}
