// Damped Newton–Raphson on n unknowns and n residuals with a finite-difference Jacobian: the shooting method that
// trajectory designers use to make a simulated flight hit its targets.

export interface NewtonResult {
  x: number[];
  f: number[];
  converged: boolean;
  iterations: number;
}

/** Solve A·x = b by Gaussian elimination with partial pivoting. */
export function linsolve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-14) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * f returns residuals scaled so that |f_i| < tol[i] means "on target". steps are the finite-difference steps and
 * maxStep the largest move allowed per iteration for each unknown.
 */
export function newton(f: (x: number[]) => number[], x0: number[], o: { steps: number[]; maxStep: number[]; tol: number[]; iterations?: number }): NewtonResult {
  let x = x0.slice();
  let fx = f(x);
  const n = x.length;
  for (let it = 0; it < (o.iterations ?? 30); it++) {
    if (fx.every((v, i) => Math.abs(v) < o.tol[i])) return { x, f: fx, converged: true, iterations: it };
    const J: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let j = 0; j < n; j++) {
      const xj = x.slice();
      xj[j] += o.steps[j];
      const fj = f(xj);
      for (let i = 0; i < n; i++) J[i][j] = (fj[i] - fx[i]) / o.steps[j];
    }
    const dx = linsolve(J, fx.map((v) => -v));
    if (!dx) break;
    const k = Math.max(1, ...dx.map((d, j) => Math.abs(d) / o.maxStep[j]));
    // Backtrack if the full (clamped) step makes things worse.
    const size = (v: number[]) => Math.hypot(...v.map((u, i) => u / o.tol[i]));
    let lambda = 1 / k;
    let xn = x.map((v, j) => v + dx[j] * lambda);
    let fn = f(xn);
    for (let b = 0; b < 6 && !(size(fn) < size(fx)); b++) {
      lambda /= 2;
      xn = x.map((v, j) => v + dx[j] * lambda);
      fn = f(xn);
    }
    x = xn;
    fx = fn;
  }
  return { x, f: fx, converged: fx.every((v, i) => Math.abs(v) < o.tol[i]), iterations: o.iterations ?? 30 };
}
