// Integrators for y' = f(t, y) on plain number arrays.
// - rk4: classic fixed step, used for powered flight where thrust, staging and guidance change on known times.
// - dopri: Dormand–Prince 5(4) with adaptive steps, used for long coasts (days to the Moon) where the step must
//   shrink near the Earth and the Moon and grow in between.

export type Deriv = (t: number, y: number[]) => number[];

export function rk4(f: Deriv, t: number, y: number[], h: number): number[] {
  const n = y.length;
  const k1 = f(t, y);
  const y2 = new Array(n);
  for (let i = 0; i < n; i++) y2[i] = y[i] + (h / 2) * k1[i];
  const k2 = f(t + h / 2, y2);
  for (let i = 0; i < n; i++) y2[i] = y[i] + (h / 2) * k2[i];
  const k3 = f(t + h / 2, y2);
  for (let i = 0; i < n; i++) y2[i] = y[i] + h * k3[i];
  const k4 = f(t + h, y2);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = y[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return out;
}

// Dormand–Prince coefficients.
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const A = [
  [],
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0];
const B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];

export interface DopriOptions {
  rtol?: number;
  atol?: number;
  hMax?: number;
  hMin?: number;
  /** Called after every accepted step; return true to stop. */
  onStep?: (t: number, y: number[]) => boolean | void;
}

/** Integrate from t0 to t1 (t1 > t0). Returns the final time and state (earlier if onStep stopped it). */
export function dopri(f: Deriv, t0: number, y0: number[], t1: number, h0: number, o: DopriOptions = {}): { t: number; y: number[] } {
  const rtol = o.rtol ?? 1e-10;
  const atol = o.atol ?? 1e-3;
  const hMax = o.hMax ?? Infinity;
  const hMin = o.hMin ?? 1e-6;
  const n = y0.length;
  let t = t0;
  let y = y0.slice();
  let h = Math.min(h0, t1 - t0);
  const k: number[][] = new Array(7);
  const tmp = new Array(n);
  while (t < t1) {
    if (t + h > t1) h = t1 - t;
    for (let s = 0; s < 7; s++) {
      for (let i = 0; i < n; i++) {
        let acc = y[i];
        for (let j = 0; j < s; j++) acc += h * A[s][j] * k[j][i];
        tmp[i] = acc;
      }
      k[s] = f(t + C[s] * h, tmp);
    }
    let err = 0;
    const y5 = new Array(n);
    for (let i = 0; i < n; i++) {
      let s5 = y[i];
      let s4 = y[i];
      for (let s = 0; s < 7; s++) {
        s5 += h * B5[s] * k[s][i];
        s4 += h * B4[s] * k[s][i];
      }
      y5[i] = s5;
      const sc = atol + rtol * Math.max(Math.abs(y[i]), Math.abs(s5));
      err = Math.max(err, Math.abs(s5 - s4) / sc);
    }
    if (err <= 1 || h <= hMin) {
      t += h;
      y = y5;
      if (o.onStep?.(t, y)) break;
    }
    const factor = err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * Math.pow(err, -0.2)));
    h = Math.min(hMax, Math.max(hMin, h * factor));
  }
  return { t, y };
}
