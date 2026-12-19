import { STRINGS, type Lang, type StringKey } from './i18n';
import { mulberry32, Normal, psiAt, heatExact, fdAt, psiOnGrid, vOnGrid, bsCall, X0, X1, CELLS, CW } from './math';

type Scene = 'heat' | 'potential' | 'option';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector(selector) as T;

let lang: Lang = (navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
function t(key: StringKey, vars?: Record<string, string>): string {
  let s: string = STRINGS[lang][key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
  return s;
}

/* ---------- The problems ---------- */

const T_MAX = 1.5;
const POT = { v0: 3, c: 0.5, w: 0.3 };
const vPot = (x: number) => POT.v0 * Math.exp(-0.5 * ((x - POT.c) / POT.w) ** 2);
const OPT = { S0: 100, r: 0.05, T: 1, K: 110, sigma: 0.25 };
const DISCOUNT = Math.exp(-OPT.r * OPT.T);

const NMAX: Record<Scene, number> = { heat: 1e6, potential: 1e5, option: 1e6 };
const STEPS: Record<Scene, number> = { heat: 120, potential: 300, option: 96 };
const STORY_COUNT = 5; // paths told one by one before the fast part
const STORY_GROW = 1300; // ms for a told path to draw itself
const STORY_GAP = 900; // ms after it lands, before the next one
const FAST_SECONDS = 7;
const DISPLAY_CAP = 2000;
const HIST_BINS = 120;

let scene: Scene = 'heat';
const point: Record<'heat' | 'potential', { x: number; t: number }> = {
  heat: { x: -0.3, t: 1 },
  potential: { x: 1.4, t: 1 },
};

// The bar's starting temperature: a hot block on the left, a warm bump on the right.
const psi = new Float64Array(CELLS);
for (let j = 0; j < CELLS; j++) {
  const x = X0 + (j + 0.5) * CW;
  const box = x > -2.4 && x < -0.7 ? 0.9 : 0;
  const bump = 0.8 * Math.exp(-0.5 * ((x - 1.7) / 0.4) ** 2);
  psi[j] = Math.max(box, bump);
}
const psiG = psiOnGrid(psi);
const vG = vOnGrid(vPot);

const [OLO, OHI] = (() => {
  const drift = (OPT.r - 0.5 * OPT.sigma ** 2) * OPT.T;
  const spread = 3.3 * OPT.sigma * Math.sqrt(OPT.T);
  return [OPT.S0 * Math.exp(drift - spread), OPT.S0 * Math.exp(drift + spread)];
})();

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
const lutCss = (v: number) => {
  const i = Math.max(0, Math.min(255, Math.round(v * 255))) * 3;
  return `rgb(${LUT[i]},${LUT[i + 1]},${LUT[i + 2]})`;
};

/* ---------- Runs ---------- */

/** A path with its steps kept, for drawing. `read` is what it found at the end, `contrib` what it adds to the sum. */
interface Path { xs: Float32Array; ws: Float32Array | null; end: number; read: number; contrib: number; born: number; i: number }
type Line =
  | { kind: 'path'; count: number }
  | { kind: 'fast' }
  | { kind: 'milestone'; n: number; avg: number }
  | { kind: 'final'; n: number; avg: number };
interface Run {
  scene: Scene;
  x: number;
  t: number;
  n: number;
  sum: number;
  exact: number;
  phase: 'story' | 'fast' | 'done';
  story: Path[];
  pending: Path | null;
  nextAt: number;
  elapsed: number;
  last: number;
  nextMilestone: number;
  hist: Float64Array;
  lines: Line[];
}

let run: Run | null = null;
let faint: Path[] = [];
const normal = new Normal(mulberry32(20261219));

function startRun(): void {
  let x = 0;
  let time = 0;
  let exact: number;
  if (scene === 'option') exact = bsCall(OPT.S0, OPT.K, OPT.r, OPT.sigma, OPT.T);
  else {
    ({ x, t: time } = point[scene]);
    exact = scene === 'heat' ? heatExact(psi, x, time) : fdAt(psiG, vG, x, time);
  }
  const now = performance.now();
  run = {
    scene, x, t: time, n: 0, sum: 0, exact, phase: 'story', story: [], pending: null, nextAt: now + 250,
    elapsed: 0, last: now, nextMilestone: 10, hist: new Float64Array(HIST_BINS), lines: [],
  };
  faint = [];
  clearDensity();
  $('#status').textContent = '';
  storyKey = '';
  wake();
}

function binPrice(r: Run, S: number): void {
  const b = Math.floor((Math.log(S / OLO) / Math.log(OHI / OLO)) * HIST_BINS);
  if (b >= 0 && b < HIST_BINS) r.hist[b] += 1;
}

/** One path with every step kept. */
function samplePath(r: Run): Path {
  const n = STEPS[r.scene];
  const xs = new Float32Array(n + 1);
  if (r.scene === 'option') {
    const dt = OPT.T / n;
    const drift = (OPT.r - 0.5 * OPT.sigma ** 2) * dt;
    const vol = OPT.sigma * Math.sqrt(dt);
    let logS = Math.log(OPT.S0);
    xs[0] = OPT.S0;
    for (let k = 1; k <= n; k++) { logS += drift + vol * normal.next(); xs[k] = Math.exp(logS); }
    const end = xs[n];
    binPrice(r, end);
    const pay = Math.max(end - OPT.K, 0);
    return { xs, ws: null, end, read: pay, contrib: DISCOUNT * pay, born: 0, i: 0 };
  }
  const dt = r.t / n;
  const sq = Math.sqrt(dt);
  const ws = r.scene === 'potential' ? new Float32Array(n + 1) : null;
  let X = r.x;
  let vPrev = vPot(X);
  let integral = 0;
  xs[0] = X;
  if (ws) ws[0] = 1;
  for (let k = 1; k <= n; k++) {
    X += sq * normal.next();
    xs[k] = X;
    if (ws) {
      const v = vPot(X);
      integral += 0.5 * (vPrev + v) * dt;
      vPrev = v;
      ws[k] = Math.exp(-integral);
    }
  }
  const read = psiAt(psi, X);
  return { xs, ws, end: X, read, contrib: (ws ? ws[n] : 1) * read, born: 0, i: 0 };
}

/** One path, only its contribution. */
function sampleQuick(r: Run): number {
  if (r.scene === 'heat') return psiAt(psi, r.x + Math.sqrt(r.t) * normal.next());
  if (r.scene === 'option') {
    const S = OPT.S0 * Math.exp((OPT.r - 0.5 * OPT.sigma ** 2) * OPT.T + OPT.sigma * Math.sqrt(OPT.T) * normal.next());
    binPrice(r, S);
    return DISCOUNT * Math.max(S - OPT.K, 0);
  }
  const n = STEPS.potential;
  const dt = r.t / n;
  const sq = Math.sqrt(dt);
  let X = r.x;
  let vPrev = vPot(X);
  let integral = 0;
  for (let k = 1; k <= n; k++) {
    X += sq * normal.next();
    const v = vPot(X);
    integral += 0.5 * (vPrev + v) * dt;
    vPrev = v;
  }
  return Math.exp(-integral) * psiAt(psi, X);
}

function addSample(r: Run, v: number): void {
  r.n++;
  r.sum += v;
  if (r.n === r.nextMilestone) {
    if (r.n < NMAX[r.scene]) r.lines.push({ kind: 'milestone', n: r.n, avg: r.sum / r.n });
    r.nextMilestone *= 10;
  }
}

function advance(now: number): void {
  const r = run;
  if (!r || r.phase === 'done') return;

  if (r.phase === 'story') {
    if (r.pending) {
      if (now - r.pending.born >= STORY_GROW) {
        const p = r.pending;
        r.pending = null;
        r.story.push(p);
        addSample(r, p.contrib);
        r.lines.push({ kind: 'path', count: r.story.length });
        r.nextAt = now + STORY_GAP;
      }
    } else if (now >= r.nextAt) {
      if (r.story.length >= STORY_COUNT) {
        r.phase = 'fast';
        r.lines.push({ kind: 'fast' });
        r.last = now;
      } else {
        const p = samplePath(r);
        p.born = now;
        p.i = r.story.length + 1;
        r.pending = p;
      }
    }
    return;
  }

  // The fast part: from 5 paths to NMAX on a log scale over FAST_SECONDS.
  r.elapsed += Math.min(0.25, (now - r.last) / 1000);
  r.last = now;
  const nmax = NMAX[r.scene];
  const a = Math.log10(STORY_COUNT);
  const b = Math.log10(nmax);
  const target = Math.min(nmax, Math.floor(10 ** (a + (b - a) * Math.min(1, r.elapsed / FAST_SECONDS))));
  const t0 = performance.now();
  for (let k = 0; k < 3 && r.n < target && faint.length < DISPLAY_CAP; k++) {
    const p = samplePath(r);
    addSample(r, p.contrib);
    faint.push(p);
    strokeFaint(p);
  }
  while (r.n < target && performance.now() - t0 < 9) {
    const end = Math.min(target, r.n + 256, r.nextMilestone);
    while (r.n < end) addSample(r, sampleQuick(r));
  }
  if (r.n >= nmax) {
    r.phase = 'done';
    r.lines.push({ kind: 'final', n: r.n, avg: r.sum / r.n });
    $('#status').textContent = t('done', { n: fmtInt(r.n), est: fmtValue(r.sum / r.n), exact: fmtValue(r.exact) });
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
    Object.assign(P, { l: 54, r: W - histW - 8, t: 24, b: H - 30 });
  } else {
    const strip = H < 420 ? 26 : 34;
    Object.assign(P, { l: 30, r: W - 16, t: 24, b: H - strip - (W < 600 ? 48 : 34) });
    Object.assign(S, { t: P.b + 6, b: P.b + 6 + strip });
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
  for (const p of faint) strokeFaint(p);
  wake();
}

const sx = (x: number) => P.l + ((x - X0) / (X1 - X0)) * (P.r - P.l);
const sy = (time: number) => P.b - (time / T_MAX) * (P.b - P.t);
const ix = (px: number) => X0 + ((px - P.l) / (P.r - P.l)) * (X1 - X0);
const iy = (py: number) => ((P.b - py) / (P.b - P.t)) * T_MAX;
const ox = (time: number) => P.l + (time / OPT.T) * (P.r - P.l);
const oy = (price: number) => P.b - (Math.log(price / OLO) / Math.log(OHI / OLO)) * (P.b - P.t);

function clearDensity(): void {
  dctx.setTransform(1, 0, 0, 1, 0, 0);
  dctx.clearRect(0, 0, density.width, density.height);
}

/** Traces the first `share` of a path's steps. */
function trace(c: CanvasRenderingContext2D, p: Path, share: number, from = 0, to?: number): void {
  const r = run!;
  const n = p.xs.length - 1;
  const last = Math.min(to ?? n, Math.max(1, Math.round(n * share)));
  c.beginPath();
  for (let k = from; k <= last; k++) {
    const X = r.scene === 'option' ? ox((k / n) * OPT.T) : sx(p.xs[k]);
    const Y = r.scene === 'option' ? oy(p.xs[k]) : sy(r.t - (k * r.t) / n);
    if (k === from) c.moveTo(X, Y); else c.lineTo(X, Y);
  }
  c.stroke();
}

function strokeFaint(p: Path): void {
  if (!run) return;
  dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  dctx.lineWidth = 1;
  if (run.scene === 'option') {
    dctx.strokeStyle = p.end > OPT.K ? 'rgba(237,78,34,0.08)' : 'rgba(150,172,210,0.07)';
    trace(dctx, p, 1);
  } else if (p.ws) {
    const n = p.xs.length - 1;
    for (let k0 = 0; k0 < n; k0 += 30) {
      dctx.strokeStyle = `rgba(214,228,255,${0.08 * p.ws[Math.min(n, k0 + 30)]})`;
      trace(dctx, p, 1, k0, Math.min(n, k0 + 30));
    }
  } else {
    dctx.strokeStyle = 'rgba(214,228,255,0.07)';
    trace(dctx, p, 1);
  }
}

/** A told path, bright, drawn up to `share` of its length. */
function strokeTold(p: Path, share: number): void {
  const r = run!;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  if (r.scene === 'option') {
    ctx.strokeStyle = p.end > OPT.K ? '#ff6a3d' : '#dce6f8';
    trace(ctx, p, share);
  } else if (p.ws) {
    const n = p.xs.length - 1;
    const last = Math.max(1, Math.round(n * share));
    for (let k0 = 0; k0 < last; k0 += 10) {
      ctx.strokeStyle = `rgba(255,255,255,${0.2 + 0.8 * p.ws[Math.min(last, k0 + 10)]})`;
      trace(ctx, p, share, k0, Math.min(last, k0 + 10));
    }
  } else {
    ctx.strokeStyle = '#ffffff';
    trace(ctx, p, share);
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

function tag(s: string, x: number, y: number, align: 'left' | 'right', color = INK): void {
  ctx.font = `12px ${MONO}`;
  const w = ctx.measureText(s).width + 12;
  const left = align === 'left' ? x : x - w;
  const cl = Math.max(4, Math.min(W - w - 4, left));
  ctx.fillStyle = 'rgba(9,12,20,0.88)';
  ctx.fillRect(cl, y - 14, w, 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(cl + 0.5, y - 13.5, w - 1, 19);
  text(s, cl + 6, y, 'left', color, 12);
}

let hover: { x: number; y: number } | null = null;

function draw(now: number): boolean {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return scene === 'option' ? drawOption(now) : drawBar(now);
}

/** Told paths: the finished ones, then the one still drawing itself. Returns whether one is animating. */
function drawTold(now: number, label: (p: Path) => void): boolean {
  const r = run;
  if (!r || r.scene !== scene) return false;
  for (const p of r.story) { strokeTold(p, 1); }
  let animating = false;
  if (r.pending) {
    const share = Math.min(1, (now - r.pending.born) / STORY_GROW);
    strokeTold(r.pending, share);
    animating = true;
  }
  for (const p of r.story) label(p);
  return animating;
}

function drawBar(now: number): boolean {
  if (scene === 'potential') {
    const g = ctx.createLinearGradient(P.l, 0, P.r, 0);
    for (let i = 0; i <= 40; i++) {
      const x = X0 + ((X1 - X0) * i) / 40;
      g.addColorStop(i / 40, `rgba(111,168,255,${(0.4 * vPot(x)) / POT.v0})`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(P.l, P.t, P.r - P.l, P.b - P.t);
    text(t('band'), sx(POT.c), P.t - 8, 'center', '#a9c8ff');
  }

  // Time runs down the chart: later at the top, the start at the bottom.
  ctx.save();
  ctx.translate(12, (P.t + P.b) / 2);
  ctx.rotate(-Math.PI / 2);
  text(`${t('atStart')}  ←  ${t('axisTime')}  →  ${t('later')}`, 0, 0, 'center', FAINT);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(P.l, P.b + 0.5); ctx.lineTo(P.r, P.b + 0.5); ctx.stroke();

  // The bar at the start, coloured by its temperature.
  const cw = (P.r - P.l) / CELLS;
  for (let j = 0; j < CELLS; j++) {
    ctx.fillStyle = lutCss(psi[j]);
    ctx.fillRect(P.l + j * cw, S.t, cw + 0.6, S.b - S.t);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.strokeRect(P.l + 0.5, S.t + 0.5, P.r - P.l - 1, S.b - S.t - 1);
  ctx.font = `11px ${MONO}`;
  const label = t('stripLabel');
  if (ctx.measureText(label).width > P.r - P.l) {
    const [first, second] = label.split(' · ');
    text(first, P.l, S.b + 16, 'left', MUTED);
    text(second ?? '', P.l, S.b + 30, 'left', MUTED);
  } else text(label, P.l, S.b + 18, 'left', MUTED);

  ctx.drawImage(density, 0, 0, W, H);

  const animating = drawTold(now, (p) => {
    if (p.end < X0 || p.end > X1) return;
    const X = sx(p.end);
    ctx.fillStyle = lutCss(p.read);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(X, P.b, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    tag(String(p.i), X - 9, P.b - 12 - ((p.i - 1) % 2) * 22, 'left');
  });

  // The spot asked about.
  const at = run && run.scene === scene ? { x: run.x, t: run.t } : point[scene as 'heat' | 'potential'];
  const px = sx(at.x);
  const py = sy(at.t);
  ctx.strokeStyle = 'rgba(237,78,34,0.6)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(px, py, 10, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = ACCENT;
  ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
  if (run && run.scene === scene && run.n > 0) {
    const right = px < (P.l + P.r) / 2;
    tag(t('pointTag', { v: fmtNum(run.sum / run.n, run.n < 100 ? 2 : 4) }), right ? px + 16 : px - 16, py - 14, right ? 'left' : 'right', WARM);
  }

  if (hover && hover.x > P.l && hover.x < P.r && hover.y > P.t && hover.y < P.b && Math.hypot(hover.x - px, hover.y - py) > 16) {
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(hover.x, hover.y, 8, 0, Math.PI * 2); ctx.stroke();
  }
  return animating;
}

function drawOption(now: number): boolean {
  ctx.lineWidth = 1;
  let lastY = Infinity;
  for (const v of [50, 60, 70, 80, 90, 100, 110, 120, 140, 160, 180, 200, 250]) {
    if (v <= OLO || v >= OHI) continue;
    const y = Math.round(oy(v)) + 0.5;
    if (lastY - y < 26) continue;
    lastY = y;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(P.r, y); ctx.stroke();
    text(`$${v}`, P.l - 8, y + 4, 'right');
  }
  for (let m = 0; m <= 12; m += 3) text(String(m), ox(m / 12), P.b + 16, 'center', FAINT);
  text(t('months'), P.r, P.b + 28, 'right', FAINT);
  ctx.save();
  ctx.translate(12, (P.t + P.b) / 2);
  ctx.rotate(-Math.PI / 2);
  text(t('axisPrice'), 0, 0, 'center', FAINT);
  ctx.restore();

  ctx.drawImage(density, 0, 0, W, H);

  // Where the years ended.
  const hx = P.r + 8;
  const hw = W - hx - 6;
  if (run && run.scene === 'option') {
    let max = 0;
    for (const v of run.hist) max = Math.max(max, v);
    if (max > 0) {
      const bh = (P.b - P.t) / HIST_BINS;
      for (let b = 0; b < HIST_BINS; b++) {
        if (!run.hist[b]) continue;
        const price = OLO * Math.exp(((b + 0.5) / HIST_BINS) * Math.log(OHI / OLO));
        ctx.fillStyle = price > OPT.K ? 'rgba(237,78,34,0.85)' : 'rgba(150,172,210,0.55)';
        ctx.fillRect(hx, P.b - (b + 1) * bh, (run.hist[b] / max) * hw, Math.max(1, bh - 0.4));
      }
    }
  }

  // The ticket price.
  const ky = oy(OPT.K);
  ctx.strokeStyle = WARM;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.moveTo(P.l, ky); ctx.lineTo(W - 6, ky); ctx.stroke();
  ctx.setLineDash([]);
  const strikeLabel = t('strike', { k: `$${OPT.K}` });
  ctx.font = `11px ${MONO}`;
  const slw = ctx.measureText(strikeLabel).width + 10;
  ctx.fillStyle = 'rgba(5,7,13,0.8)';
  ctx.fillRect(P.l + 4, ky - 20, slw, 17);
  text(strikeLabel, P.l + 9, ky - 7, 'left', WARM);

  // Legend.
  ctx.font = `11px ${MONO}`;
  const items: [string, string][] = [[ACCENT, t('legendAbove', { k: `$${OPT.K}` })], ['rgba(190,205,230,0.85)', t('legendBelow')]];
  const lw = Math.max(...items.map(([, s]) => ctx.measureText(s).width)) + 40;
  ctx.fillStyle = 'rgba(5,7,13,0.82)';
  ctx.fillRect(P.l + 4, P.t, lw, 42);
  items.forEach(([color, s], i) => {
    ctx.fillStyle = color;
    ctx.fillRect(P.l + 12, P.t + 10 + i * 17, 16, 8);
    text(s, P.l + 34, P.t + 18 + i * 17, 'left', INK);
  });

  const animating = drawTold(now, (p) => {
    const y = oy(p.end);
    ctx.fillStyle = p.end > OPT.K ? ACCENT : '#dce6f8';
    ctx.beginPath(); ctx.arc(P.r, y, 4.5, 0, Math.PI * 2); ctx.fill();
    tag(`${p.i}`, P.r + 8, y + 5, 'left');
  });

  // Today.
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(ox(0), oy(OPT.S0), 5, 0, Math.PI * 2); ctx.fill();
  text(t('today'), ox(0) + 10, oy(OPT.S0) - 10, 'left', INK);

  if (run && run.scene === 'option' && run.n > 0) {
    tag(t('pointTag', { v: fmtMoney(run.sum / run.n) }), P.r - 4, P.t + 14, 'right', WARM);
  }
  return animating;
}

/* ---------- Numbers ---------- */

function fmtInt(n: number): string { return n.toLocaleString(lang === 'es' ? 'es-CL' : 'en-US'); }
function fmtNum(v: number, digits: number): string {
  const s = v.toFixed(digits).replace('-', '−');
  return lang === 'es' ? s.replace('.', ',') : s;
}
function fmtMoney(v: number): string { return `$${fmtNum(v, 2)}`; }
function fmtValue(v: number): string { return scene === 'option' ? `$${fmtNum(v, 3)}` : fmtNum(v, 4); }
function fmtPct(w: number): string { return `${Math.round(w * 100)}${lang === 'es' ? ' %' : '%'}`; }

/* ---------- What each path did ---------- */

function pathText(r: Run, p: Path): string {
  if (r.scene === 'option') {
    return p.end > OPT.K
      ? t('optionAbove', { i: String(p.i), s: fmtMoney(p.end), k: `$${OPT.K}`, pay: fmtMoney(p.read), c: fmtMoney(p.contrib) })
      : t('optionBelow', { i: String(p.i), s: fmtMoney(p.end), k: `$${OPT.K}` });
  }
  const dir = t(p.end < r.x ? 'left' : 'right');
  const zone = t(p.read >= 0.6 ? 'zoneHot' : p.read >= 0.15 ? 'zoneWarm' : 'zoneCold');
  if (r.scene === 'heat') return t('heatLand', { i: String(p.i), dir, zone, v: fmtNum(p.read, 2) });
  const w = p.ws![p.ws!.length - 1];
  const land = t('potentialLand', { i: String(p.i), dir, zone, v: fmtNum(p.read, 2) });
  return `${land} ${w < 0.995 ? t('potentialBand', { w: fmtPct(w), c: fmtNum(p.contrib, 2) }) : t('potentialClear', { c: fmtNum(p.contrib, 2) })}`;
}

function sumText(r: Run, count: number): string {
  const told = r.story.slice(0, count);
  const f = (v: number) => (r.scene === 'option' ? fmtMoney(v) : fmtNum(v, 2));
  const avg = told.reduce((s, p) => s + p.contrib, 0) / count;
  return t('avgLine', { n: String(count), terms: told.map((p) => f(p.contrib)).join(' + '), avg: f(avg) });
}

let storyKey = '';
function renderStory(): void {
  const r = run && run.scene === scene ? run : null;
  const key = `${lang}|${scene}|${r ? r.lines.length : -1}`;
  if (key === storyKey) return;
  storyKey = key;
  const list = $('#story');
  const items: HTMLLIElement[] = [];
  const li = (cls: string, body: string, num?: string, sum?: string) => {
    const el = document.createElement('li');
    if (num) {
      const n = document.createElement('span');
      n.className = 'num';
      n.textContent = num;
      el.append(n);
    }
    const b = document.createElement('span');
    b.className = cls;
    b.textContent = body;
    if (sum) {
      const s = document.createElement('span');
      s.className = 'sum';
      s.textContent = sum;
      b.append(s);
    }
    el.append(b);
    items.push(el);
  };
  if (!r) li('empty', t('storyEmpty'));
  else {
    const name = t(scene === 'heat' ? 'exactHeat' : scene === 'potential' ? 'exactPotential' : 'exactOption');
    for (const line of r.lines) {
      if (line.kind === 'path') {
        const p = r.story[line.count - 1];
        li('', pathText(r, p), String(p.i), sumText(r, line.count));
      } else if (line.kind === 'fast') li('fast', t('fastStart'));
      else if (line.kind === 'milestone') li('fast', t('milestone', { n: fmtInt(line.n), avg: fmtValue(line.avg) }));
      else li('final', t('finalLine', { name, exact: fmtValue(r.exact), n: fmtInt(line.n), diff: fmtValue(Math.abs(line.avg - r.exact)) }));
    }
  }
  list.replaceChildren(...items);
  list.scrollTop = list.scrollHeight;
}

function updateBar(): void {
  const r = run && run.scene === scene ? run : null;
  $('#n').textContent = r ? fmtInt(r.n) : '0';
  $('#exact-label').textContent = t(scene === 'heat' ? 'exactHeat' : scene === 'potential' ? 'exactPotential' : 'exactOption');
  $('#est').textContent = r && r.n > 0 ? fmtValue(r.sum / r.n) : '—';
  $('#exact').textContent = r ? fmtValue(r.exact) : '—';
  $('#go').textContent = r ? t('again') : t('launch');
  $('#bar').dataset.phase = !r ? 'idle' : r.phase === 'done' ? 'done' : 'running';
  const idle = $('#idle');
  idle.hidden = !!r;
  idle.textContent = scene === 'option' ? t('idleOption') : t('idleHeat');
  renderStory();
}

/* ---------- Loop ---------- */

let scheduled = false;
function wake(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame((now) => {
    scheduled = false;
    advance(now);
    const animating = draw(now);
    updateBar();
    if (animating || (run && run.phase !== 'done')) wake();
  });
}

/* ---------- Input ---------- */

function local(e: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

canvas.addEventListener('pointerdown', (e) => {
  const p = local(e);
  if (p.x < P.l || p.x > P.r || p.y < P.t || p.y > P.b) return;
  if (scene !== 'option') point[scene] = { x: ix(p.x), t: Math.max(0.05, iy(p.y)) };
  startRun();
});
canvas.addEventListener('pointermove', (e) => {
  hover = local(e);
  canvas.style.cursor = hover.x > P.l && hover.x < P.r && hover.y > P.t && hover.y < P.b ? 'pointer' : 'default';
  wake();
});
canvas.addEventListener('pointerleave', () => { hover = null; wake(); });
canvas.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  startRun();
});
$('#go').addEventListener('click', () => startRun());

/* ---------- Scenes and language ---------- */

const EQUATIONS: Record<Scene, string> = {
  heat: '<span>∂u/∂t = ½ ∂²u/∂x²</span><span>u(x, t) = E[ ψ(x + W<sub>t</sub>) ]</span>',
  potential: '<span>∂u/∂t = ½ ∂²u/∂x² − V(x) u</span><span>u(x, t) = E[ e<sup>−∫ V(x + W<sub>s</sub>) ds</sup> ψ(x + W<sub>t</sub>) ]</span>',
  option: '<span>∂C/∂t + ½σ²S² ∂²C/∂S² + rS ∂C/∂S − rC = 0</span><span>C = e<sup>−rT</sup> E[ max(S<sub>T</sub> − K, 0) ]</span>',
};

function setScene(next: Scene): void {
  scene = next;
  run = null;
  faint = [];
  clearDensity();
  $('#status').textContent = '';
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-scene]')) b.setAttribute('aria-pressed', String(b.dataset.scene === scene));
  $('#equation').innerHTML = EQUATIONS[scene];
  layout();
  applyText();
  wake();
}

function applyText(): void {
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) node.textContent = t(node.dataset.i18n as StringKey);
  for (const node of document.querySelectorAll<HTMLElement>('[data-lang]')) node.hidden = node.dataset.lang !== lang;
  const key = scene === 'heat' ? 'Heat' : scene === 'potential' ? 'Potential' : 'Option';
  $('#lead').textContent = t(`lead${key}` as StringKey);
  $('#body').textContent = t(`body${key}` as StringKey);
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
