// A small line chart on a canvas: one or two series over time, a cursor at the playback time, and event marks.
// Simulated events are solid ticks; the real flight's are dashed lines labelled "flight", so the two read side by side.

export interface Series {
  x: number[];
  y: number[];
  color: string;
  label?: string;
  /** Plot against its own scale on the right edge (a second quantity in other units). */
  right?: boolean;
}

export interface Mark {
  x: number;
  label: string;
  real?: boolean;
}

export interface ChartSpec {
  title: string;
  series: Series[];
  marks: Mark[];
  xFormat: (x: number) => string;
  yFormat?: (y: number) => string;
}

const FONT = '10px "IBM Plex Mono", ui-monospace, monospace';

export function drawChart(canvas: HTMLCanvasElement, spec: ChartSpec, cursor: number | null) {
  const dpr = Math.min(devicePixelRatio, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const pad = { l: 40, r: 10, t: 22, b: 18 };
  const hasRight = spec.series.some((s) => s.right);
  if (hasRight) pad.r = 40;
  let x0 = Infinity, x1 = -Infinity;
  for (const s of spec.series) for (const v of s.x) (x0 = Math.min(x0, v)), (x1 = Math.max(x1, v));
  if (!Number.isFinite(x0) || x1 <= x0) return;
  // One vertical scale per side.
  const scaleOf = (right: boolean) => {
    let y0 = Infinity, y1 = -Infinity;
    for (const s of spec.series) if (!!s.right === right) for (const v of s.y) if (Number.isFinite(v)) (y0 = Math.min(y0, v)), (y1 = Math.max(y1, v));
    if (!Number.isFinite(y0)) return null;
    if (y0 > 0 && y0 < (y1 - y0) * 0.6) y0 = 0;
    if (y1 === y0) y1 = y0 + 1;
    const top = y1, span = y1 - y0;
    return { y0, y1: y1 + span * 0.06, top };
  };
  const L = scaleOf(false)!, R = scaleOf(true);
  const X = (v: number) => pad.l + ((v - x0) / (x1 - x0)) * (w - pad.l - pad.r);
  const Yof = (sc: { y0: number; y1: number }) => (v: number) => h - pad.b - ((v - sc.y0) / (sc.y1 - sc.y0)) * (h - pad.t - pad.b);
  const Y = Yof(L);
  const y0 = L.y0, span = L.top - L.y0, y1 = L.y1;
  const yf = spec.yFormat ?? ((v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)));

  g.font = FONT;
  // frame and axis labels
  g.strokeStyle = 'rgba(255,255,255,0.1)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(pad.l, pad.t);
  g.lineTo(pad.l, h - pad.b);
  g.lineTo(w - pad.r, h - pad.b);
  g.stroke();
  g.fillStyle = '#6b7586';
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  g.fillText(yf(y1 - span * 0.06), pad.l - 4, Y(y1 - span * 0.06));
  g.fillText(yf(y0), pad.l - 4, Y(y0));
  if (R) {
    const YR = Yof(R);
    g.textAlign = 'left';
    g.fillStyle = spec.series.find((s) => s.right)!.color;
    g.fillText(yf(R.top), w - pad.r + 4, YR(R.top));
    g.fillText(yf(R.y0), w - pad.r + 4, YR(R.y0));
    g.fillStyle = '#6b7586';
  }
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.fillText(spec.xFormat(x0), pad.l, h - pad.b + 4);
  g.textAlign = 'right';
  g.fillText(spec.xFormat(x1), w - pad.r, h - pad.b + 4);
  // title
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#9aa4b4';
  g.fillText(spec.title.toUpperCase(), pad.l, 12);
  let lx = pad.l + g.measureText(spec.title.toUpperCase()).width + 12;
  for (const s of spec.series) {
    if (!s.label) continue;
    g.fillStyle = s.color;
    g.fillRect(lx, 7, 10, 2);
    g.fillStyle = '#9aa4b4';
    g.fillText(s.label, lx + 14, 12);
    lx += 14 + g.measureText(s.label).width + 12;
  }
  // marks
  for (const m of spec.marks) {
    if (!Number.isFinite(m.x) || m.x < x0 || m.x > x1) continue;
    const x = X(m.x);
    g.strokeStyle = m.real ? 'rgba(255,180,107,0.75)' : 'rgba(255,255,255,0.35)';
    g.setLineDash(m.real ? [3, 3] : []);
    g.beginPath();
    g.moveTo(x, pad.t);
    g.lineTo(x, h - pad.b);
    g.stroke();
    g.setLineDash([]);
  }
  // series
  for (const s of spec.series) {
    const Ys = s.right && R ? Yof(R) : Y;
    g.strokeStyle = s.color;
    g.lineWidth = 1.6;
    g.beginPath();
    let started = false;
    for (let i = 0; i < s.x.length; i++) {
      if (!Number.isFinite(s.y[i])) continue;
      const px = X(s.x[i]), py = Ys(s.y[i]);
      if (!started) (g.moveTo(px, py), (started = true));
      else g.lineTo(px, py);
    }
    g.stroke();
  }
  // mark labels on top of the lines: each takes the first row where it does not touch a label already placed
  g.textBaseline = 'top';
  const taken: [number, number, number][] = []; // row, left, right
  const sorted = spec.marks.filter((m) => Number.isFinite(m.x) && m.x >= x0 && m.x <= x1).sort((a, b) => a.x - b.x);
  for (const m of sorted) {
    const x = X(m.x);
    const tw = g.measureText(m.label).width;
    const right = x + 3 + tw > w - pad.r;
    const left = right ? x - 3 - tw : x + 3;
    let row = 0;
    while (taken.some(([r, l, rr]) => r === row && left < rr + 4 && left + tw > l - 4)) row++;
    taken.push([row, left, left + tw]);
    g.fillStyle = m.real ? '#ffb46b' : '#cfd5df';
    g.textAlign = 'left';
    g.fillText(m.label, left, pad.t + 2 + row * 11);
  }
  // cursor
  if (cursor !== null && cursor >= x0 && cursor <= x1) {
    const x = X(cursor);
    g.strokeStyle = '#ed4e22';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, pad.t);
    g.lineTo(x, h - pad.b);
    g.stroke();
  }
}
