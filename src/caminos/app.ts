import { STRINGS, STEPS as STEP_TEXT, type Lang, type StringKey } from './i18n';
import { mulberry32, Normal, psiAt, heatExact, fdField, fdAt, psiOnGrid, vOnGrid, bsCall, X0, X1, CELLS, CW } from './math';

type Scene = 'heat' | 'potential' | 'option';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector(selector) as T;

let lang: Lang = (navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
function t(key: StringKey, vars?: Record<string, string>): string {
  let s: string = STRINGS[lang][key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

/* ---------- The problems ---------- */

const T_MAX = 1.5;
const ROWS = 150;
const POT = { v0: 3, c: 0.5, w: 0.3 };
const vPot = (x: number) => POT.v0 * Math.exp(-0.5 * ((x - POT.c) / POT.w) ** 2);
const vZero = () => 0;
const OPT = { S0: 100, r: 0.05, T: 1 };
let strike = 110;
let sigma = 0.25;

const NMAX: Record<Scene, number> = { heat: 1e6, potential: 1e5, option: 1e6 };
const STEPS: Record<Scene, number> = { heat: 120, potential: 300, option: 96 };
const RUN_SECONDS = 10;
const DISPLAY_CAP = 2500;
const RECENT = 7;
const GROW_MS = 380;
const HIST_BINS = 160;

let scene: Scene = 'heat';

const psi = new Float64Array(CELLS);
for (let j = 0; j < CELLS; j++) {
  const x = X0 + (j + 0.5) * CW;
  const box = x > -2.4 && x < -0.7 ? 0.9 : 0;
  const bump = 0.8 * Math.exp(-0.5 * ((x - 1.7) / 0.4) ** 2);
  psi[j] = Math.max(box, bump);
}

/* ---------- Colour ---------- */

const STOPS: [number, number, number, number][] = [
  [0, 5, 7, 13], [0.25, 59, 13, 107], [0.5, 186, 46, 107], [0.75, 250, 133, 51], [1, 255, 242, 158],
];
const LUT = new Uint8ClampedArray(256 * 3);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  let k = 0;
  while (k < STOPS.length - 2 && v > STOPS[k + 1][0]) k++;
  const [a, b] = [STOPS[k], STOPS[k + 1]];
  const f = (v - a[0]) / (b[0] - a[0]);
  for (let c = 0; c < 3; c++) LUT[i * 3 + c] = a[c + 1] + f * (b[c + 1] - a[c + 1]);
}
const lutIndex = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
const lutCss = (v: number) => {
  const i = lutIndex(v) * 3;
  return `rgb(${LUT[i]},${LUT[i + 1]},${LUT[i + 2]})`;
};

/* ---------- The solution field (heat and potential) ---------- */

const fieldCanvas = document.createElement('canvas');
fieldCanvas.width = CELLS + 1;
fieldCanvas.height = ROWS;
const fieldCtx = fieldCanvas.getContext('2d')!;

function renderField(): void {
  const field = fdField(psiOnGrid(psi), vOnGrid(scene === 'potential' ? vPot : vZero), T_MAX, ROWS);
  const cols = CELLS + 1;
  const img = fieldCtx.createImageData(cols, ROWS);
  for (let r = 0; r < ROWS; r++) {
    const y = ROWS - 1 - r;
    for (let c = 0; c < cols; c++) {
      const i = lutIndex(field[r * cols + c]) * 3;
      const o = (y * cols + c) * 4;
      img.data[o] = LUT[i];
      img.data[o + 1] = LUT[i + 1];
      img.data[o + 2] = LUT[i + 2];
      img.data[o + 3] = 255;
    }
  }
  fieldCtx.putImageData(img, 0, 0);
}

/* ---------- Runs ---------- */

interface Check { n: number; err: number; se: number }
interface DPath { xs: Float32Array; ws: Float32Array | null; value: number; above: boolean; born: number; committed: boolean }
interface Run {
  scene: Scene;
  x: number;
  t: number;
  strike: number;
  sigma: number;
  lo: number;
  hi: number;
  n: number;
  sum: number;
  sumSq: number;
  exact: number;
  checks: Check[];
  nextCheck: number;
  elapsed: number;
  last: number;
  paused: boolean;
  done: boolean;
  hist: Float64Array;
}

let run: Run | null = null;
/** One path picked every so often and labelled with what it found, as a worked example. */
let example: DPath | null = null;
let exampleRun: Run | null = null;
let exampleAt = 0;
const EXAMPLE_MS = 1600;
let drawn: DPath[] = [];
let recent: DPath[] = [];
const normal = new Normal(mulberry32(20261219));

function optionRange(sig: number): [number, number] {
  const drift = (OPT.r - 0.5 * sig * sig) * OPT.T;
  const spread = 3.3 * sig * Math.sqrt(OPT.T);
  return [OPT.S0 * Math.exp(drift - spread), OPT.S0 * Math.exp(drift + spread)];
}

function startRun(x = 0, time = 0): void {
  const [lo, hi] = optionRange(sigma);
  let exact: number;
  if (scene === 'heat') exact = heatExact(psi, x, time);
  else if (scene === 'potential') exact = fdAt(psiOnGrid(psi), vOnGrid(vPot), x, time);
  else exact = bsCall(OPT.S0, strike, OPT.r, sigma, OPT.T);
  run = {
    scene, x, t: time, strike, sigma, lo, hi, n: 0, sum: 0, sumSq: 0, exact, checks: [], nextCheck: 1,
    elapsed: 0, last: performance.now(), paused: false, done: false, hist: new Float64Array(HIST_BINS),
  };
  drawn = [];
  recent = [];
  clearDensity();
  $('#status').textContent = '';
  wake();
}

function binPosition(r: Run, X: number, w: number): void {
  const b = Math.floor(((X - X0) / (X1 - X0)) * HIST_BINS);
  if (b >= 0 && b < HIST_BINS) r.hist[b] += w;
}
function binPrice(r: Run, S: number): void {
  const b = Math.floor((Math.log(S / r.lo) / Math.log(r.hi / r.lo)) * HIST_BINS);
  if (b >= 0 && b < HIST_BINS) r.hist[b] += 1;
}

/** One path. With `keep`, its steps are recorded for drawing. */
function samplePath(r: Run, keep: boolean): number {
  if (r.scene === 'heat') {
    if (!keep) {
      const X = r.x + Math.sqrt(r.t) * normal.next();
      binPosition(r, X, 1);
      return psiAt(psi, X);
    }
    const n = STEPS.heat;
    const sq = Math.sqrt(r.t / n);
    const xs = new Float32Array(n + 1);
    let X = r.x;
    xs[0] = X;
    for (let k = 1; k <= n; k++) xs[k] = X += sq * normal.next();
    binPosition(r, X, 1);
    const value = psiAt(psi, X);
    pushDisplay({ xs, ws: null, value, above: false, born: performance.now(), committed: false });
    return value;
  }
  if (r.scene === 'potential') {
    const n = STEPS.potential;
    const dt = r.t / n;
    const sq = Math.sqrt(dt);
    const xs = keep ? new Float32Array(n + 1) : null;
    const ws = keep ? new Float32Array(n + 1) : null;
    let X = r.x;
    let vPrev = vPot(X);
    let integral = 0;
    if (xs && ws) { xs[0] = X; ws[0] = 1; }
    for (let k = 1; k <= n; k++) {
      X += sq * normal.next();
      const v = vPot(X);
      integral += 0.5 * (vPrev + v) * dt;
      vPrev = v;
      if (xs && ws) { xs[k] = X; ws[k] = Math.exp(-integral); }
    }
    const w = Math.exp(-integral);
    binPosition(r, X, w);
    const value = w * psiAt(psi, X);
    if (xs) pushDisplay({ xs, ws, value: psiAt(psi, X), above: false, born: performance.now(), committed: false });
    return value;
  }
  const { S0, r: rate, T } = OPT;
  const sg = r.sigma;
  let ST: number;
  if (!keep) {
    ST = S0 * Math.exp((rate - 0.5 * sg * sg) * T + sg * Math.sqrt(T) * normal.next());
  } else {
    const n = STEPS.option;
    const dt = T / n;
    const drift = (rate - 0.5 * sg * sg) * dt;
    const vol = sg * Math.sqrt(dt);
    const xs = new Float32Array(n + 1);
    let logS = Math.log(S0);
    xs[0] = S0;
    for (let k = 1; k <= n; k++) { logS += drift + vol * normal.next(); xs[k] = Math.exp(logS); }
    ST = xs[n];
    pushDisplay({ xs, ws: null, value: ST, above: ST > r.strike, born: performance.now(), committed: false });
  }
  binPrice(r, ST);
  return Math.exp(-rate * T) * Math.max(ST - r.strike, 0);
}

function pushDisplay(p: DPath): void {
  drawn.push(p);
  recent.push(p);
  while (recent.length > RECENT) {
    const old = recent.shift()!;
    if (!old.committed) commit(old);
  }
}

function addSample(r: Run, v: number): void {
  r.n++;
  r.sum += v;
  r.sumSq += v * v;
  if (r.n >= r.nextCheck) {
    const mean = r.sum / r.n;
    const variance = Math.max(0, r.sumSq / r.n - mean * mean);
    r.checks.push({ n: r.n, err: Math.abs(mean - r.exact), se: Math.sqrt(variance / r.n) });
    r.nextCheck = Math.max(r.n + 1, Math.ceil(r.nextCheck * 10 ** 0.1));
  }
}

function advance(now: number): void {
  const r = run;
  if (!r || r.paused || r.done) return;
  r.elapsed += Math.min(1, (now - r.last) / 1000);
  r.last = now;
  const nmax = NMAX[r.scene];
  const target = Math.min(nmax, Math.max(1, Math.floor(10 ** ((Math.log10(nmax) * r.elapsed) / RUN_SECONDS))));
  const t0 = performance.now();
  if (r.n < target && drawn.length < DISPLAY_CAP) addSample(r, samplePath(r, true));
  while (r.n < target && performance.now() - t0 < 9) {
    const end = Math.min(target, r.n + 256);
    while (r.n < end) addSample(r, samplePath(r, false));
  }
  if (r.n >= nmax) {
    r.done = true;
    const mean = r.sum / r.n;
    $('#status').textContent = t('done', { n: fmtInt(r.n), est: fmtValue(mean, r.scene), exact: fmtValue(r.exact, r.scene) });
  }
}

/* ---------- Canvas and geometry ---------- */

const stage = $('#stage');
const canvas = $<HTMLCanvasElement>('#plot');
const ctx = canvas.getContext('2d')!;
const density = document.createElement('canvas');
const dctx = density.getContext('2d')!;
let W = 0;
let H = 0;
let dpr = 1;
const P = { l: 0, r: 0, t: 0, b: 0 };
const S = { t: 0, b: 0 };

function layout(): void {
  if (scene === 'option') {
    const histW = W < 520 ? 56 : 92;
    Object.assign(P, { l: 52, r: W - histW - 8, t: 20, b: H - 32 });
  } else {
    const strip = H < 420 ? 48 : 64;
    Object.assign(P, { l: 46, r: W - 18, t: 18, b: H - strip - 46 });
    Object.assign(S, { t: P.b + 10, b: P.b + 10 + strip });
  }
}

function resize(): void {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = stage.clientWidth;
  H = stage.clientHeight;
  for (const c of [canvas, density]) {
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
  }
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  layout();
  clearDensity();
  for (const p of drawn) if (p.committed) strokePath(dctx, p, 1, false);
  wake();
}

const sx = (x: number) => P.l + ((x - X0) / (X1 - X0)) * (P.r - P.l);
const sy = (time: number) => P.b - (time / T_MAX) * (P.b - P.t);
const ix = (px: number) => X0 + ((px - P.l) / (P.r - P.l)) * (X1 - X0);
const iy = (py: number) => ((P.b - py) / (P.b - P.t)) * T_MAX;
function priceRange(): [number, number] { return run && run.scene === 'option' ? [run.lo, run.hi] : optionRange(sigma); }
const ox = (time: number) => P.l + (time / OPT.T) * (P.r - P.l);
function oy(price: number): number { const [lo, hi] = priceRange(); return P.b - (Math.log(price / lo) / Math.log(hi / lo)) * (P.b - P.t); }
function oyInv(py: number): number { const [lo, hi] = priceRange(); return lo * Math.exp(((P.b - py) / (P.b - P.t)) * Math.log(hi / lo)); }

function clearDensity(): void {
  dctx.setTransform(1, 0, 0, 1, 0, 0);
  dctx.clearRect(0, 0, density.width, density.height);
}

function commit(p: DPath): void {
  p.committed = true;
  strokePath(dctx, p, 1, false);
}

/** Draws a path's first `share` of steps. Bright paths are the newest ones on top. */
function strokePath(c: CanvasRenderingContext2D, p: DPath, share: number, bright: boolean, alpha = 1, emph = false): void {
  const r = run;
  if (!r) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = p.xs.length - 1;
  const last = Math.max(1, Math.round(n * share));
  c.lineJoin = 'round';
  if (r.scene === 'option') {
    c.lineWidth = emph ? 2.4 : bright ? 1.4 : 1;
    c.strokeStyle = emph
      ? (p.above ? ACCENT : '#dce6f8')
      : bright
      ? (p.above ? `rgba(237,78,34,${alpha})` : `rgba(190,205,230,${alpha})`)
      : (p.above ? 'rgba(237,78,34,0.07)' : 'rgba(150,172,210,0.06)');
    c.beginPath();
    for (let k = 0; k <= last; k++) {
      const X = ox((k / n) * OPT.T);
      const Y = oy(p.xs[k]);
      if (k === 0) c.moveTo(X, Y); else c.lineTo(X, Y);
    }
    c.stroke();
    return;
  }
  const dt = r.t / n;
  c.lineWidth = emph ? 2.4 : bright ? 1.4 : 1;
  const chunk = p.ws ? 20 : n;
  for (let k0 = 0; k0 < last; k0 += chunk) {
    const k1 = Math.min(last, k0 + chunk);
    const w = p.ws ? p.ws[k1] : 1;
    c.strokeStyle = bright ? `rgba(255,255,255,${alpha * (0.25 + 0.75 * w)})` : `rgba(214,228,255,${0.07 * w})`;
    c.beginPath();
    for (let k = k0; k <= k1; k++) {
      const X = sx(p.xs[k]);
      const Y = sy(r.t - k * dt);
      if (k === k0) c.moveTo(X, Y); else c.lineTo(X, Y);
    }
    c.stroke();
  }
}

/* ---------- Drawing ---------- */

const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const INK = '#eef1f6';
const MUTED = '#9aa4b4';
const FAINT = '#6b7586';
const ACCENT = '#ed4e22';
const WARM = '#ffb46b';

function text(s: string, x: number, y: number, align: CanvasTextAlign = 'left', color = MUTED, size = 11): void {
  ctx.font = `${size}px ${MONO}`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function tag(s: string, x: number, y: number, align: 'left' | 'right'): void {
  ctx.font = `12px ${MONO}`;
  const w = ctx.measureText(s).width + 12;
  const left = align === 'left' ? x : x - w;
  const cl = Math.max(4, Math.min(W - w - 4, left));
  ctx.fillStyle = 'rgba(9,12,20,0.85)';
  ctx.fillRect(cl, y - 14, w, 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.strokeRect(cl + 0.5, y - 13.5, w - 1, 19);
  text(s, cl + 6, y, 'left', INK, 12);
}

type Swatch = 'line' | 'heat' | 'band' | 'above' | 'below';
function legend(items: [Swatch, string][]): void {
  ctx.font = `11px ${MONO}`;
  const w = Math.max(...items.map(([, s]) => ctx.measureText(s).width)) + 44;
  const h = items.length * 17 + 8;
  const x = P.l + 8;
  const y = P.t + 6;
  ctx.fillStyle = 'rgba(5,7,13,0.82)';
  ctx.fillRect(x, y, w, h);
  items.forEach(([kind, label], i) => {
    const cy = y + 12 + i * 17;
    const x0 = x + 8;
    if (kind === 'line') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x0, cy + 3); ctx.lineTo(x0 + 6, cy - 3); ctx.lineTo(x0 + 12, cy + 1); ctx.lineTo(x0 + 18, cy - 4); ctx.stroke();
    } else if (kind === 'heat') {
      const g = ctx.createLinearGradient(x0, 0, x0 + 18, 0);
      for (const [stop, r, gg, b] of STOPS) g.addColorStop(stop, `rgb(${r},${gg},${b})`);
      ctx.fillStyle = g;
      ctx.fillRect(x0, cy - 5, 18, 9);
    } else {
      ctx.fillStyle = kind === 'band' ? 'rgba(111,168,255,0.6)' : kind === 'above' ? ACCENT : 'rgba(190,205,230,0.85)';
      ctx.fillRect(x0, cy - 5, 18, 9);
    }
    text(label, x0 + 26, cy + 4, 'left', INK);
  });
}

function pickExample(now: number): void {
  if (exampleRun !== run) { example = null; exampleRun = run; }
  if (!run || run.done || run.paused) return;
  if (example && now - exampleAt < EXAMPLE_MS) return;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (now - recent[i].born >= GROW_MS) { example = recent[i]; exampleAt = now; return; }
  }
}

let hover: { x: number; y: number } | null = null;
let painting = false;
let draggingStrike = false;
let cursor = { x: 0.4, t: 0.9 };

function draw(now: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (scene === 'option') drawOption(now);
  else drawField(now);
}

function drawRecent(now: number): boolean {
  let animating = false;
  recent.forEach((p, i) => {
    const age = now - p.born;
    const share = Math.min(1, age / GROW_MS);
    if (share < 1) animating = true;
    else if (!p.committed) commit(p);
    const fade = (i + 1) / recent.length;
    strokePath(ctx, p, share, true, 0.25 + 0.75 * fade);
  });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return animating;
}

function drawField(now: number): void {
  // The exact solution, faintly, as the backdrop.
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.55;
  ctx.drawImage(fieldCanvas, P.l, P.t, P.r - P.l, P.b - P.t);
  ctx.globalAlpha = 1;

  if (scene === 'potential') {
    const g = ctx.createLinearGradient(P.l, 0, P.r, 0);
    for (let i = 0; i <= 40; i++) {
      const x = X0 + ((X1 - X0) * i) / 40;
      g.addColorStop(i / 40, `rgba(111,168,255,${(0.42 * vPot(x)) / POT.v0})`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(P.l, P.t, P.r - P.l, P.b - P.t);
    text(t('band'), sx(POT.c), P.t + 14, 'center', '#a9c8ff');
  }

  // Axes.
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (const tt of [0.5, 1, 1.5]) {
    ctx.beginPath(); ctx.moveTo(P.l, Math.round(sy(tt)) + 0.5); ctx.lineTo(P.r, Math.round(sy(tt)) + 0.5); ctx.stroke();
    text(tt.toFixed(1).replace('.', lang === 'es' ? ',' : '.'), P.l - 8, sy(tt) + 4, 'right');
  }
  text('0', P.l - 8, P.b + 4, 'right');
  ctx.save();
  ctx.translate(14, (P.t + P.b) / 2);
  ctx.rotate(-Math.PI / 2);
  text(t('axisTime'), 0, 0, 'center', FAINT);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.moveTo(P.l, P.b + 0.5); ctx.lineTo(P.r, P.b + 0.5); ctx.stroke();

  // Paths.
  ctx.drawImage(density, 0, 0, W, H);
  const animating = drawRecent(now);

  // The starting temperature strip.
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.fillRect(P.l, S.t, P.r - P.l, S.b - S.t);
  const cw = (P.r - P.l) / CELLS;
  for (let j = 0; j < CELLS; j++) {
    if (psi[j] <= 0) continue;
    const h = psi[j] * (S.b - S.t - 4);
    ctx.fillStyle = lutCss(psi[j]);
    ctx.fillRect(P.l + j * cw, S.b - h, cw + 0.6, h);
  }
  ctx.font = `10.5px ${MONO}`;
  let hint = t('drawHint');
  if (ctx.measureText(hint).width + 10 > P.r - P.l) hint = hint.split(' · ').slice(0, 2).join(' · ');
  const hintW = ctx.measureText(hint).width + 10;
  ctx.fillStyle = 'rgba(5,7,13,0.78)';
  ctx.fillRect(P.l + 1, S.t + 1, hintW, 17);
  text(hint, P.l + 6, S.t + 13, 'left', MUTED, 10.5);
  for (let x = X0; x <= X1; x += 1) {
    text(String(x).replace('-', '−'), sx(x), S.b + 15, 'center', FAINT);
  }
  text(t('axisX'), P.r, S.b + 30, 'right', FAINT);

  if (run && run.scene !== 'option') {
    // Where the paths landed.
    let max = 0;
    for (const v of run.hist) max = Math.max(max, v);
    if (max > 0) {
      const bw = (P.r - P.l) / HIST_BINS;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let b = 0; b < HIST_BINS; b++) {
        const y = S.b - (run.hist[b] / max) * (S.b - S.t - 18);
        if (b === 0) ctx.moveTo(P.l, y); else ctx.lineTo(P.l + b * bw, y);
        ctx.lineTo(P.l + (b + 1) * bw, y);
      }
      ctx.stroke();
    }
    for (const p of recent) {
      if (now - p.born < GROW_MS) continue;
      const X = p.xs[p.xs.length - 1];
      if (X < X0 || X > X1) continue;
      ctx.fillStyle = lutCss(p.value);
      ctx.beginPath(); ctx.arc(sx(X), P.b, 3, 0, Math.PI * 2); ctx.fill();
    }
    // The point asked about.
    const px = sx(run.x);
    const py = sy(run.t);
    ctx.strokeStyle = 'rgba(237,78,34,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(px, py, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill();
    if (run.n > 0) {
      const right = px < (P.l + P.r) / 2;
      tag(t('tempTag', { v: fmtValue(run.sum / run.n, run.scene) }), right ? px + 16 : px - 16, py - 12, right ? 'left' : 'right');
    }
    // A worked example: one path and what it read.
    pickExample(now);
    const ex = example;
    if (ex) {
      strokePath(ctx, ex, 1, true, 1, true);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const last = ex.xs.length - 1;
      const X = ex.xs[last];
      if (X >= X0 && X <= X1) {
        const ex0 = sx(X);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ex0, P.b, 4, 0, Math.PI * 2); ctx.fill();
        const label = ex.ws
          ? t('examplePotential', { v: fmtNum(ex.value, 2), w: `${Math.round(ex.ws[last] * 100)}${lang === 'es' ? ' %' : '%'}`, p: fmtNum(ex.value * ex.ws[last], 2) })
          : t('exampleHeat', { x: fmtNum(X, 2), v: fmtNum(ex.value, 2) });
        const right = ex0 < (P.l + P.r) / 2;
        tag(label, right ? ex0 + 8 : ex0 - 8, P.b - 12, right ? 'left' : 'right');
      }
    }
  }

  const items: [Swatch, string][] = [['line', t('legendPath')], ['heat', t('legendHeat')]];
  if (scene === 'potential') items.push(['band', t('legendBand')]);
  legend(items);

  // Hover or keyboard cursor.
  const c = hover && hover.y < P.b && hover.y > P.t && hover.x > P.l && hover.x < P.r ? { x: ix(hover.x), t: iy(hover.y) } : document.activeElement === canvas ? cursor : null;
  const nearRun = c && run && Math.hypot(sx(c.x) - sx(run.x), sy(c.t) - sy(run.t)) < 40;
  if (c && !painting && !nearRun) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(sx(c.x), sy(c.t), 7, 0, Math.PI * 2); ctx.stroke();
    const sep = lang === 'es' ? ',' : '.';
    text(`x ${c.x.toFixed(2).replace('.', sep)} · t ${c.t.toFixed(2).replace('.', sep)}`, sx(c.x) + 12, sy(c.t) - 10, 'left', INK);
  }

  if (animating || (run && !run.paused && !run.done)) wake();
}

function niceTicks(lo: number, hi: number): number[] {
  const candidates = [10, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 140, 160, 180, 200, 250, 300, 400, 500, 700, 1000];
  const out: number[] = [];
  let lastY = Infinity;
  for (const v of candidates) {
    if (v <= lo || v >= hi) continue;
    const y = oy(v);
    if (lastY - y >= 26) { out.push(v); lastY = y; }
  }
  return out;
}

function drawOption(now: number): void {
  const [lo, hi] = priceRange();
  ctx.lineWidth = 1;
  for (const v of niceTicks(lo, hi)) {
    const y = Math.round(oy(v)) + 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(P.r, y); ctx.stroke();
    text(`$${v}`, P.l - 8, y + 4, 'right');
  }
  for (let m = 0; m <= 12; m += 3) {
    text(String(m), ox(m / 12), P.b + 16, 'center', FAINT);
  }
  text(t('months'), P.r, P.b + 28, 'right', FAINT);
  ctx.save();
  ctx.translate(12, (P.t + P.b) / 2);
  ctx.rotate(-Math.PI / 2);
  text(t('axisPrice'), 0, 0, 'center', FAINT);
  ctx.restore();

  ctx.drawImage(density, 0, 0, W, H);
  const animating = drawRecent(now);

  // Where the year ended.
  const hx = P.r + 8;
  const hw = W - hx - 6;
  if (run && run.scene === 'option') {
    let max = 0;
    for (const v of run.hist) max = Math.max(max, v);
    if (max > 0) {
      const bh = (P.b - P.t) / HIST_BINS;
      for (let b = 0; b < HIST_BINS; b++) {
        if (!run.hist[b]) continue;
        const price = lo * Math.exp(((b + 0.5) / HIST_BINS) * Math.log(hi / lo));
        ctx.fillStyle = price > run.strike ? 'rgba(237,78,34,0.85)' : 'rgba(150,172,210,0.55)';
        ctx.fillRect(hx, P.b - (b + 1) * bh, (run.hist[b] / max) * hw, Math.max(1, bh - 0.4));
      }
    }
  }

  // Today.
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(ox(0), oy(OPT.S0), 4, 0, Math.PI * 2); ctx.fill();
  text(t('start'), ox(0) + 10, oy(OPT.S0) - 10, 'left', INK);

  // The strike.
  const ky = oy(strike);
  ctx.strokeStyle = WARM;
  ctx.lineWidth = draggingStrike ? 2 : 1.4;
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.moveTo(P.l, ky); ctx.lineTo(W - 6, ky); ctx.stroke();
  ctx.setLineDash([]);
  const strikeLabel = t('strike', { k: `$${strike}` });
  ctx.font = `11px ${MONO}`;
  const slw = ctx.measureText(strikeLabel).width + 10;
  ctx.fillStyle = 'rgba(5,7,13,0.8)';
  ctx.fillRect(P.r - slw, ky - 20, slw, 17);
  text(strikeLabel, P.r - 5, ky - 7, 'right', WARM);

  if (run && run.scene === 'option' && run.n > 0) {
    tag(t('priceTag', { v: fmtValue(run.sum / run.n, 'option') }), P.r - 4, P.t + 18, 'right');
  }

  // A worked example: one year and what the ticket paid.
  if (run && run.scene === 'option') {
    pickExample(now);
    const ex = example;
    if (ex) {
      strokePath(ctx, ex, 1, true, 1, true);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const ST = ex.value;
      const ey = oy(ST);
      ctx.fillStyle = ex.above ? ACCENT : '#dce6f8';
      ctx.beginPath(); ctx.arc(P.r, ey, 4, 0, Math.PI * 2); ctx.fill();
      const label = ex.above
        ? t('exampleAbove', { s: fmtMoney(ST), p: fmtMoney(ST - run.strike) })
        : t('exampleBelow', { s: fmtMoney(ST) });
      let ly = Math.max(P.t + 44, Math.min(P.b - 6, ey - 10));
      if (Math.abs(ly - (ky - 7)) < 22) ly = ey > ky ? Math.max(ly, ky + 26) : Math.min(ly, ky - 26);
      tag(label, P.r - 12, ly, 'right');
    }
  }

  legend([['above', t('legendAbove', { k: `$${strike}` })], ['below', t('legendBelow')]]);

  if (animating || (run && !run.paused && !run.done)) wake();
}

/* ---------- Convergence plot ---------- */

const conv = $<HTMLCanvasElement>('#conv');
const cctx = conv.getContext('2d')!;

function drawConvergence(): void {
  const w = conv.clientWidth;
  const h = conv.clientHeight;
  if (!w || !h) return;
  if (conv.width !== Math.round(w * dpr)) { conv.width = Math.round(w * dpr); conv.height = Math.round(h * dpr); }
  cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cctx.clearRect(0, 0, w, h);
  const r = run;
  const decades = Math.log10(NMAX[r ? r.scene : scene]);
  const pad = { l: 4, r: 4, t: 4, b: 4 };
  cctx.strokeStyle = 'rgba(255,255,255,0.08)';
  cctx.lineWidth = 1;
  for (let d = 0; d <= decades; d++) {
    const x = Math.round(pad.l + (d / decades) * (w - pad.l - pad.r)) + 0.5;
    cctx.beginPath(); cctx.moveTo(x, pad.t); cctx.lineTo(x, h - pad.b); cctx.stroke();
  }
  if (!r || r.checks.length === 0) return;
  const last = r.checks[r.checks.length - 1];
  const s = last.se * Math.sqrt(last.n); // sample standard deviation
  const vals = r.checks.flatMap((c) => [c.err, c.se]).filter((v) => v > 0);
  vals.push(s, s / Math.sqrt(NMAX[r.scene]));
  const top = Math.ceil(Math.log10(Math.max(...vals)));
  const bottom = Math.min(top - 3, Math.floor(Math.log10(Math.min(...vals))));
  const X = (n: number) => pad.l + (Math.log10(n) / decades) * (w - pad.l - pad.r);
  const Y = (v: number) => pad.t + ((top - Math.log10(Math.max(v, 10 ** bottom))) / (top - bottom)) * (h - pad.t - pad.b);
  if (s > 0) {
    cctx.strokeStyle = 'rgba(255,255,255,0.55)';
    cctx.setLineDash([3, 3]);
    cctx.beginPath(); cctx.moveTo(X(1), Y(s)); cctx.lineTo(X(NMAX[r.scene]), Y(s / Math.sqrt(NMAX[r.scene]))); cctx.stroke();
    cctx.setLineDash([]);
  }
  cctx.strokeStyle = ACCENT;
  cctx.lineWidth = 1.4;
  cctx.beginPath();
  r.checks.forEach((c, i) => { if (i === 0) cctx.moveTo(X(c.n), Y(c.err)); else cctx.lineTo(X(c.n), Y(c.err)); });
  cctx.stroke();
  cctx.fillStyle = ACCENT;
  cctx.beginPath(); cctx.arc(X(last.n), Y(last.err), 2.5, 0, Math.PI * 2); cctx.fill();
}

/* ---------- Numbers ---------- */

function fmtInt(n: number): string { return n.toLocaleString(lang === 'es' ? 'es-CL' : 'en-US'); }
function fmtNum(v: number, digits: number): string {
  const s = v.toFixed(digits).replace('-', '−');
  return lang === 'es' ? s.replace('.', ',') : s;
}
function fmtMoney(v: number): string { return `$${fmtNum(v, 2)}`; }
function fmtValue(v: number, sc: Scene): string {
  const s = sc === 'option' ? `$${v.toFixed(3)}` : v.toFixed(4);
  return lang === 'es' ? s.replace('.', ',') : s;
}

function updateBar(): void {
  const r = run;
  const sc = r ? r.scene : scene;
  $('#n').textContent = r ? fmtInt(r.n) : '0';
  const exactKey: StringKey = sc === 'heat' ? 'exactHeat' : sc === 'potential' ? 'exactPotential' : 'exactOption';
  $('#exact-label').textContent = t(exactKey);
  if (r && r.n > 0) {
    const mean = r.sum / r.n;
    const se = Math.sqrt(Math.max(0, r.sumSq / r.n - mean * mean) / r.n);
    $('#est').textContent = fmtValue(mean, sc);
    $('#ci').textContent = `± ${fmtValue(1.96 * se, sc)}`;
    $('#exact').textContent = fmtValue(r.exact, sc);
    $('#err').textContent = fmtValue(Math.abs(mean - r.exact), sc);
  } else {
    for (const id of ['#est', '#exact', '#err']) $(id).textContent = '—';
    $('#ci').textContent = '';
  }
  const toggle = $('#toggle');
  toggle.hidden = !r;
  if (r) toggle.textContent = r.done ? t('again') : r.paused ? t('resume') : t('pause');
  $('#bar').dataset.phase = !r ? 'idle' : r.done ? 'done' : 'running';
  const idle = $('#idle');
  idle.hidden = !!r;
  idle.textContent = scene === 'option' ? t('idleOption') : t('idleHeat');
  drawConvergence();
}

/* ---------- Loop ---------- */

let scheduled = false;
function wake(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame((now) => {
    scheduled = false;
    advance(now);
    draw(now);
    updateBar();
  });
}

/* ---------- Input ---------- */

function local(e: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

let lastPaint: number | null = null;
let fieldQueued = false;
function queueField(): void {
  if (fieldQueued) return;
  fieldQueued = true;
  requestAnimationFrame(() => { fieldQueued = false; renderField(); wake(); });
}

function paint(px: number, py: number): void {
  const j = Math.floor((ix(px) - X0) / CW);
  const v = Math.max(0, Math.min(1, (S.b - py) / (S.b - S.t - 4)));
  const from = lastPaint ?? j;
  const [a, b] = from < j ? [from, j] : [j, from];
  for (let k = Math.max(0, a - 1); k <= Math.min(CELLS - 1, b + 1); k++) psi[k] = v;
  lastPaint = j;
  queueField();
}

canvas.addEventListener('pointerdown', (e) => {
  const p = local(e);
  if (scene === 'option') {
    if (Math.abs(p.y - oy(strike)) < 12 && p.x > P.l) {
      draggingStrike = true;
      canvas.setPointerCapture(e.pointerId);
      run = null;
      clearDensity();
      drawn = [];
      recent = [];
    } else if (p.x > P.l && p.x < W && p.y > P.t && p.y < P.b) {
      startRun();
    }
  } else if (p.y >= S.t && p.y <= S.b + 6 && p.x >= P.l && p.x <= P.r) {
    painting = true;
    lastPaint = null;
    canvas.setPointerCapture(e.pointerId);
    paint(p.x, p.y);
  } else if (p.x >= P.l && p.x <= P.r && p.y >= P.t && p.y < P.b) {
    cursor = { x: ix(p.x), t: Math.max(0.02, iy(p.y)) };
    startRun(cursor.x, cursor.t);
  }
  wake();
});

canvas.addEventListener('pointermove', (e) => {
  const p = local(e);
  hover = p;
  if (painting) paint(p.x, p.y);
  if (draggingStrike) {
    const [lo, hi] = priceRange();
    strike = Math.round(Math.max(lo * 1.05, Math.min(hi * 0.95, oyInv(p.y))));
  }
  if (scene === 'option') canvas.style.cursor = draggingStrike || Math.abs(p.y - oy(strike)) < 12 ? 'ns-resize' : 'crosshair';
  else canvas.style.cursor = p.y >= S.t ? 'ns-resize' : 'crosshair';
  wake();
});

function release(): void {
  if (painting) {
    painting = false;
    lastPaint = null;
    renderField();
    if (run) startRun(run.x, run.t);
  }
  if (draggingStrike) {
    draggingStrike = false;
    startRun();
  }
  wake();
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { hover = null; wake(); });
canvas.addEventListener('focus', wake);
canvas.addEventListener('blur', wake);

canvas.addEventListener('keydown', (e) => {
  if (scene === 'option') {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const [lo, hi] = priceRange();
      strike = Math.max(Math.ceil(lo * 1.05), Math.min(Math.floor(hi * 0.95), strike + (e.key === 'ArrowUp' ? 1 : -1)));
      run = null; drawn = []; recent = []; clearDensity();
    } else if (e.key === 'Enter' || e.key === ' ') startRun();
    else return;
  } else {
    const step = e.shiftKey ? 0.5 : 0.1;
    if (e.key === 'ArrowLeft') cursor.x = Math.max(X0, cursor.x - step);
    else if (e.key === 'ArrowRight') cursor.x = Math.min(X1, cursor.x + step);
    else if (e.key === 'ArrowUp') cursor.t = Math.min(T_MAX, cursor.t + step / 2);
    else if (e.key === 'ArrowDown') cursor.t = Math.max(0.02, cursor.t - step / 2);
    else if (e.key === 'Enter' || e.key === ' ') startRun(cursor.x, cursor.t);
    else return;
  }
  e.preventDefault();
  wake();
});

$('#toggle').addEventListener('click', () => {
  const r = run;
  if (!r) return;
  if (r.done) { if (r.scene === 'option') startRun(); else startRun(r.x, r.t); return; }
  r.paused = !r.paused;
  r.last = performance.now();
  wake();
});

const sigmaInput = $<HTMLInputElement>('#sigma');
sigmaInput.addEventListener('input', () => {
  sigma = Number(sigmaInput.value);
  $('#sigma-value').textContent = `${Math.round(sigma * 100)}%`;
  const [lo, hi] = optionRange(sigma);
  strike = Math.round(Math.max(lo * 1.05, Math.min(hi * 0.95, strike)));
  run = null; drawn = []; recent = []; clearDensity();
  wake();
});
sigmaInput.addEventListener('change', () => startRun());

/* ---------- Scenes and language ---------- */

const EQUATIONS: Record<Scene, string> = {
  heat: '<span>∂u/∂t = ½ ∂²u/∂x²</span><span>u(x, t) = E[ ψ(x + W<sub>t</sub>) ]</span>',
  potential: '<span>∂u/∂t = ½ ∂²u/∂x² − V(x) u</span><span>u(x, t) = E[ e<sup>−∫ V(x + W<sub>s</sub>) ds</sup> ψ(x + W<sub>t</sub>) ]</span>',
  option: '<span>∂C/∂t + ½σ²S² ∂²C/∂S² + rS ∂C/∂S − rC = 0</span><span>C = e<sup>−rT</sup> E[ max(S<sub>T</sub> − K, 0) ]</span>',
};

function setScene(next: Scene): void {
  scene = next;
  run = null;
  drawn = [];
  recent = [];
  clearDensity();
  $('#status').textContent = '';
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-scene]')) b.setAttribute('aria-pressed', String(b.dataset.scene === scene));
  $('#equation').innerHTML = EQUATIONS[scene];
  $('#sigma-wrap').hidden = scene !== 'option';
  layout();
  if (scene !== 'option') renderField();
  applyText();
  wake();
}

function applyText(): void {
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) node.textContent = t(node.dataset.i18n as StringKey);
  for (const node of document.querySelectorAll<HTMLElement>('[data-lang]')) node.hidden = node.dataset.lang !== lang;
  const key = scene === 'heat' ? 'heat' : scene === 'potential' ? 'potential' : 'option';
  $('#instruction').textContent = t(`${key}Instruction` as StringKey);
  const steps = $('#steps');
  steps.replaceChildren(...STEP_TEXT[lang][key].map((line) => {
    const li = document.createElement('li');
    li.textContent = line;
    return li;
  }));
  $('#language').textContent = t('language');
  canvas.setAttribute('aria-label', t('canvasLabel'));
  updateBar();
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-scene]')) {
  b.addEventListener('click', () => setScene(b.dataset.scene as Scene));
}
$('#language').addEventListener('click', () => { lang = lang === 'en' ? 'es' : 'en'; applyText(); wake(); });

const about = $<HTMLDialogElement>('#about');
$('#about-open').addEventListener('click', () => about.showModal());
$('#about-close').addEventListener('click', () => about.close());
about.addEventListener('click', (e) => { if (e.target === about) about.close(); });

new ResizeObserver(() => resize()).observe(stage);
document.fonts?.ready.then(() => wake());
setScene('heat');
resize();
