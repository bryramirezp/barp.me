import { drawChart } from '../vuelo/charts.ts';
import { DEFAULT_DESIGN, type Design, type SweepKey } from './model.ts';
import { SOURCES, SOURCE_BY_KEY, type Source } from './sources.ts';
import { STRINGS, fill, type Lang, type StringKey } from './i18n.ts';
import type { Best, Reply, Request } from './worker.ts';
import { G0, MU_EARTH, R_EARTH } from '../vuelo/consts.ts';

// Afuera's two sections share the language chosen in either.
const saved = (() => { try { return localStorage.getItem('afuera-lang'); } catch { return null; } })();
let lang: Lang = saved === 'es' || saved === 'en' ? saved : navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en';
const T = (k: StringKey, vars?: Record<string, string | number>) => (vars ? fill(STRINGS[lang][k], vars) : STRINGS[lang][k]);
const nf = (v: number, d = 0) => v.toLocaleString(lang === 'es' ? 'es-CL' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const km = (m: number, d = 2) => nf(m / 1000, d);
const pct = (f: number) => `${nf(f * 100, f < 0.1 ? 1 : 0)} %`;
const t1 = (kg: number) => nf(kg / 1000, kg < 10_000 ? 1 : 0);
const clock = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min ${nf(Math.round(s % 60))} s` : `${nf(s / 3600, 1)} h`);
const powerText = (w: number) => (w >= 1e6 ? `${nf(w / 1e6, w < 1e7 ? 2 : 0)} MW/kg` : w >= 1e3 ? `${nf(w / 1e3, w < 1e4 ? 1 : 0)} kW/kg` : `${nf(w, 0)} W/kg`);
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;

// ---- knobs ---------------------------------------------------------------------------------------------------------

interface Knob {
  key: 've' | 'specificPower' | 'thrustToWeight' | 'upperShare' | 'kick' | 'latitude';
  label: StringKey;
  min: number;
  max: number;
  log?: boolean;
  text: (v: number) => string;
}

const KNOBS: Knob[] = [
  { key: 've', label: 've', min: 1_500, max: 100_000, log: true, text: (v) => `${km(v, v < 10_000 ? 2 : 0)} km/s` },
  { key: 'specificPower', label: 'power', min: 10, max: 30e6, log: true, text: powerText },
  { key: 'thrustToWeight', label: 'tw', min: 0.8, max: 4, text: (v) => `${nf(v, 2)} g` },
  { key: 'upperShare', label: 'upper', min: 0.08, max: 0.5, text: (v) => pct(v) },
  { key: 'kick', label: 'kick', min: 0.5, max: 12, text: (v) => `${nf(v, 1)}°` },
  { key: 'latitude', label: 'latitude', min: 0, max: 65, text: (v) => `${nf(v, 0)}°` },
];
const STEPS = 1000;
const toSlider = (k: Knob, v: number) => Math.round(STEPS * (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min)));
const fromSlider = (k: Knob, s: number) => (k.log ? k.min * Math.pow(k.max / k.min, s / STEPS) : k.min + ((k.max - k.min) * s) / STEPS);

const SWEEPS: { key: SweepKey; label: StringKey; log: boolean; text: (v: number) => string }[] = [
  { key: 've', label: 've', log: true, text: (v) => `${km(v, v < 10_000 ? 1 : 0)} km/s` },
  { key: 'specificPower', label: 'power', log: true, text: powerText },
  { key: 'thrustToWeight', label: 'tw', log: false, text: (v) => `${nf(v, 1)} g` },
  { key: 'kick', label: 'kick', log: false, text: (v) => `${nf(v, 1)}°` },
];

// ---- state ---------------------------------------------------------------------------------------------------------

let design: Design = DEFAULT_DESIGN(SOURCE_BY_KEY.get('hydrogen')!);
let sweepKey: SweepKey = 've';
let current: Best | null = null;
const compare = new Map<string, { payload: number; time: number; outcome: string }>();
let sweep: { value: number; payload: number; time: number }[] = [];
let sweepProgress = { i: 0, n: 0 };

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let ids = 0;
const ask = { design: 0, compare: 0, sweep: 0 };
const send = (r: Request) => worker.postMessage(r);

function run() {
  ask.design = ++ids;
  send({ type: 'design', id: ask.design, design });
  setStatus(T('flying'));
  clearTimeout(slowTimer);
  slowTimer = window.setTimeout(() => {
    ask.compare = ++ids;
    compare.clear();
    send({ type: 'compare', id: ask.compare, design });
    runSweep();
  }, 350);
}
let slowTimer = 0;
function runSweep() {
  ask.sweep = ++ids;
  sweep = [];
  sweepProgress = { i: 0, n: 0 };
  send({ type: 'sweep', id: ask.sweep, design, key: sweepKey });
  drawSweep();
}

worker.onmessage = (e: MessageEvent<Reply>) => {
  const m = e.data;
  if (m.type === 'design' && m.id === ask.design) {
    current = m.best;
    setStatus('');
    renderResult();
    drawTrajectory();
  } else if (m.type === 'compare' && m.id === ask.compare) {
    compare.set(m.key, m);
    drawCompare();
  } else if (m.type === 'sweep' && m.id === ask.sweep) {
    sweep.push(m);
    sweepProgress = { i: m.i + 1, n: m.n };
    drawSweep();
  } else if (m.type === 'done' && m.id === ask.sweep) {
    sweepProgress = { i: 0, n: 0 };
    drawSweep();
  }
};

// ---- controls ------------------------------------------------------------------------------------------------------

function renderControls() {
  const box = $('controls');
  const seg = (name: string, items: [string, string, boolean][]) =>
    `<div class="seg" role="group" data-seg="${name}">${items.map(([v, label, on]) => `<button type="button" data-v="${v}" aria-pressed="${on}">${label}</button>`).join('')}</div>`;
  box.innerHTML = `
    <div class="row"><span class="eyebrow">${T('source')}</span>
      <div class="sources">${SOURCES.map((s) => `<button type="button" data-source="${s.key}" aria-pressed="${s.key === design.source.key}">${s.name[lang]}${s.hypothetical ? ` <span class="tag">${T('hypothetical')}</span>` : ''}</button>`).join('')}</div>
    </div>
    <p class="source-note">${design.source.note[lang]} <span class="faint">${design.source.energy}</span></p>
    <div class="row"><span class="eyebrow">${T('target')}</span>${seg('target', [['orbit', T('orbit'), design.target === 'orbit'], ['escape', T('escape'), design.target === 'escape']])}</div>
    <div class="row"><span class="eyebrow">${T('stages')}</span>${seg('stages', [['1', '1', design.stages === 1], ['2', '2', design.stages === 2]])}</div>
    ${KNOBS.map(
      (k) => `<label class="knob" ${k.key === 'upperShare' && design.stages === 1 ? 'hidden' : ''}>
        <span class="eyebrow">${T(k.label)}</span>
        <input type="range" min="0" max="${STEPS}" value="${toSlider(k, design[k.key])}" data-knob="${k.key}" />
        <span class="knob-value mono" data-value="${k.key}">${k.text(design[k.key])}</span>
      </label>`,
    ).join('')}
    <button type="button" class="ghost reset" id="reset">${T('reset')}</button>`;
}

$('controls').addEventListener('input', (e) => {
  const input = e.target as HTMLInputElement;
  const key = input.dataset.knob as Knob['key'] | undefined;
  if (!key) return;
  const k = KNOBS.find((x) => x.key === key)!;
  design = { ...design, [key]: fromSlider(k, +input.value) };
  $('controls').querySelector(`[data-value="${key}"]`)!.textContent = k.text(design[key]);
  clearTimeout(knobTimer);
  knobTimer = window.setTimeout(run, 120);
});
let knobTimer = 0;

$('controls').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.dataset.source) design = pickSource(SOURCE_BY_KEY.get(b.dataset.source)!);
  else if (b.id === 'reset') design = pickSource(design.source);
  else {
    const seg = b.closest<HTMLElement>('[data-seg]')?.dataset.seg;
    if (seg === 'target') design = { ...design, target: b.dataset.v as Design['target'] };
    else if (seg === 'stages') design = { ...design, stages: +b.dataset.v! as 1 | 2 };
    else return;
  }
  renderControls();
  run();
});

const pickSource = (s: Source): Design => ({ ...design, source: s, ve: s.ve, specificPower: s.specificPower });

$('sweep-key').addEventListener('change', (e) => {
  sweepKey = (e.target as HTMLSelectElement).value as SweepKey;
  runSweep();
});

// ---- result: sentence, formula, Δv budget --------------------------------------------------------------------------

function setStatus(s: string) {
  $('status').textContent = s;
}

function outcomeText(b: Best): string {
  const f = b.flight;
  const d = design;
  if (f.success) {
    const base = T(d.target === 'orbit' ? 'successOrbit' : 'successEscape', { p: t1(b.payload), s: pct(b.payload / d.liftoffMass), t: clock(f.time) });
    return b.payload < d.liftoffMass * 0.001 ? `${base} ${T('noPayload')}` : base;
  }
  const last = f.samples[f.samples.length - 1];
  switch (f.outcome) {
    case 'engineTooHeavy': {
      // The engine for liftoff thrust alone, before any air losses.
      const m = (0.5 * d.thrustToWeight * d.liftoffMass * G0 * d.ve) / d.specificPower;
      return T('engineTooHeavy', { ve: km(d.ve, 1), power: powerText(d.specificPower), m: t1(m) }) + (d.source.seaLevel === 0 && d.ve === d.source.ve ? ` ${T('noAir')}` : '');
    }
    case 'noLiftoff':
      return T('noLiftoff', { tw: nf(f.liftoffTW, 2) });
    case 'noPropellant':
      return T('noPropellant');
    case 'crashed':
      return T('crashed', { alt: km(Math.max(0, ...f.samples.map((p) => p.alt)), 1) });
    case 'timeout':
      return T('timeout');
    default: {
      // How far from the goal: the speed it would need at its height, against what it has.
      const r = R_EARTH + (last?.alt ?? 0);
      const need = d.target === 'escape' ? Math.sqrt((2 * MU_EARTH) / r) : Math.sqrt(MU_EARTH / (R_EARTH + d.orbitAltitude));
      const v = f.final.speed;
      return T('short', { alt: km(last?.alt ?? 0, 0), v: km(v), gap: km(Math.max(0, need - v)) });
    }
  }
}

function renderResult() {
  if (!current) return;
  const b = current;
  const f = b.flight;
  const d = design;
  $('lead').textContent = outcomeText(b);
  $('lead').className = `lead ${f.success ? 'ok' : 'fail'}`;

  // The rocket equation, stage by stage, as built for this payload.
  const lines: string[] = [];
  const st = f.built.stages;
  let m0 = d.liftoffMass;
  let capacity = 0;
  st.forEach((s, i) => {
    if (i === 1) m0 = d.upperShare * d.liftoffMass;
    const mf = m0 - Math.max(0, s.prop);
    const dv = s.prop > 0 && mf > 0 ? d.ve * Math.log(m0 / mf) : 0;
    capacity += dv;
    lines.push(T('stageLine', { n: i + 1, ve: km(d.ve), m0: t1(m0), mf: t1(Math.max(0, mf)), dv: km(dv) }));
  });
  const engines = st.reduce((s, x) => s + x.engine, 0);
  lines.push(T('sumLine', { dv: km(capacity) }));
  lines.push(T('engineLine', { m: t1(engines), p: pct(engines / d.liftoffMass) }));
  $('formula').innerHTML = `<p class="eq mono">Δv = vₑ · ln(m₀ / m<sub>f</sub>)</p><p class="eq mono">m<sub>engine</sub> = ½ · T · vₑ / P</p>${lines.map((l) => `<p class="mono line">${l}</p>`).join('')}`;

  // Mass at liftoff, stacked: what the rocket is made of.
  const parts: [string, number, string][] = [];
  st.forEach((s, i) => {
    parts.push([`${i + 1} · prop`, Math.max(0, s.prop), i ? '#ffb46b' : '#ed4e22']);
    parts.push([`${i + 1} · tanks`, s.tanks > 0 ? s.tanks : 0, '#6b7586']);
    parts.push([`${i + 1} · engine`, s.engine, '#c9d2e0']);
  });
  parts.push(['payload', b.payload, '#62d0a6']);
  const massTotal = parts.reduce((s, p) => s + p[1], 0) || 1;
  $('mass').innerHTML = `<div class="stack">${parts.map(([label, v, c]) => (v > 0 ? `<i style="width:${(100 * v) / massTotal}%;background:${c}" title="${label}: ${t1(v)} t"></i>` : '')).join('')}</div>
    <div class="stack-legend mono">${parts.filter((p) => p[1] > massTotal * 0.004).map(([label, v, c]) => `<span><i style="background:${c}"></i>${label} ${t1(v)} t</span>`).join('')}</div>`;

  // Where the Δv went: the four terms add up to what the propellant gave.
  const dv = f.deltaV;
  if (dv.engines > 0) {
    const terms: [StringKey, number, string][] = [
      ['speedGained', dv.speedGained, '#62d0a6'],
      ['gravity', dv.gravity, '#ed4e22'],
      ['drag', dv.drag, '#ffb46b'],
      ['steering', dv.steering, '#7d8db5'],
    ];
    const tot = terms.reduce((s, t) => s + Math.max(0, t[1]), 0) || 1;
    $('budget').innerHTML = `<div class="stack">${terms.map(([, v, c]) => `<i style="width:${(100 * Math.max(0, v)) / tot}%;background:${c}"></i>`).join('')}</div>
      <table class="terms mono">${terms.map(([k, v, c]) => `<tr><td><i style="background:${c}"></i>${T(k)}</td><td>${km(v)} km/s</td></tr>`).join('')}
      <tr class="sum"><td>= ${lang === 'es' ? 'el propelente dio' : 'the propellant gave'}</td><td>${km(dv.rocket)} km/s</td></tr></table>
      <p class="muted">${T('rotation', { v: km(dv.rotation) })}</p>`;
  } else $('budget').innerHTML = `<p class="muted">—</p>`;
}

// ---- drawing -------------------------------------------------------------------------------------------------------

function fit(canvas: HTMLCanvasElement) {
  const dpr = Math.min(devicePixelRatio, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.font = '10px "IBM Plex Mono", ui-monospace, monospace';
  g.textAlign = 'left'; // the context keeps its state between draws
  g.textBaseline = 'alphabetic';
  return { g, w, h };
}

const STAGE_COLORS = ['#ed4e22', '#ffb46b'];

/** Altitude against distance over the ground, drawn to one scale so the climb looks as flat as it really is. */
function drawTrajectory() {
  const canvas = $<HTMLCanvasElement>('trajectory');
  const { g, w, h } = fit(canvas);
  if (!current) return;
  const s = current.flight.samples;
  if (!s.length) return;
  const pts = s.map((p) => ({ down: R_EARTH * Math.atan2(p.x, p.y), alt: p.alt, stage: p.stage }));
  const target = design.target === 'orbit' ? design.orbitAltitude : 0;
  const maxDown = Math.max(...pts.map((p) => p.down), 50_000);
  const maxAlt = Math.max(...pts.map((p) => p.alt), target * 1.15, 10_000);
  const pad = { l: 44, r: 14, t: 18, b: 24 };
  const W = w - pad.l - pad.r, H = h - pad.t - pad.b;
  // One scale for both axes unless that would make the path a line; then stretch altitude, and say so.
  const scale = Math.min(W / maxDown, H / maxAlt);
  const flat = maxAlt * (W / maxDown) < H * 0.25;
  const sx = flat ? W / maxDown : scale, sy = flat ? H / maxAlt : scale;
  const X = (d: number) => pad.l + d * sx, Y = (a: number) => h - pad.b - a * sy;
  // the ground, followed along the curve: altitude is measured from the surface below the rocket
  g.strokeStyle = 'rgba(98,140,200,0.6)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(pad.l, h - pad.b);
  g.lineTo(w - pad.r, h - pad.b);
  g.stroke();
  if (target) {
    g.setLineDash([4, 4]);
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    g.beginPath();
    g.moveTo(pad.l, Y(target));
    g.lineTo(w - pad.r, Y(target));
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#9aa4b4';
    g.textAlign = 'right';
    g.fillText(`${T('targetLine')} ${km(target, 0)} km`, w - pad.r, Y(target) - 4);
  }
  g.lineWidth = 2;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i], q = pts[i - 1];
    g.strokeStyle = p.stage < 0 ? 'rgba(255,255,255,0.45)' : STAGE_COLORS[p.stage] ?? '#fff';
    g.beginPath();
    g.moveTo(X(q.down), Y(q.alt));
    g.lineTo(X(p.down), Y(p.alt));
    g.stroke();
  }
  // axes
  g.fillStyle = '#6b7586';
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  g.fillText(`${km(maxAlt, 0)} km`, pad.l - 4, Y(maxAlt));
  g.fillText('0', pad.l - 4, Y(0));
  g.textAlign = 'right';
  g.textBaseline = 'top';
  g.fillText(`${km(maxDown, 0)} km →`, w - pad.r, h - pad.b + 6);
  g.textAlign = 'left';
  g.fillStyle = '#9aa4b4';
  g.textBaseline = 'alphabetic';
  let lx = pad.l;
  const legend: [string, string][] = [[T('stage1'), STAGE_COLORS[0]], ...(design.stages === 2 ? [[T('stage2'), STAGE_COLORS[1]] as [string, string]] : []), [T('coast'), 'rgba(255,255,255,0.45)']];
  for (const [label, c] of legend) {
    g.fillStyle = c;
    g.fillRect(lx, 8, 10, 2);
    g.fillStyle = '#9aa4b4';
    g.fillText(label, lx + 14, 12);
    lx += 26 + g.measureText(label).width;
  }
  if (flat) {
    g.fillStyle = '#6b7586';
    g.fillText(lang === 'es' ? `altura ×${nf(sy / sx, 0)}` : `height ×${nf(sy / sx, 0)}`, lx, 12);
  }
}

function drawCompare() {
  const canvas = $<HTMLCanvasElement>('compare');
  const { g, w, h } = fit(canvas);
  const pad = { l: 150, r: 96, t: 22, b: 6 };
  g.fillStyle = '#9aa4b4';
  g.textBaseline = 'alphabetic';
  g.fillText(T('compare').toUpperCase(), 8, 12);
  const rowH = (h - pad.t - pad.b) / SOURCES.length;
  const vals = SOURCES.map((s) => compare.get(s.key));
  const max = Math.max(...vals.map((v) => (v ? v.payload : 0)), design.liftoffMass * 0.01);
  SOURCES.forEach((s, i) => {
    const y = pad.t + i * rowH;
    const v = vals[i];
    const mid = y + rowH / 2;
    g.textBaseline = 'middle';
    g.textAlign = 'right';
    g.fillStyle = s.key === design.source.key ? '#eef1f6' : '#9aa4b4';
    g.fillText(s.name[lang], pad.l - 8, mid);
    if (!v) return;
    const bw = ((w - pad.l - pad.r) * v.payload) / max;
    g.fillStyle = s.key === design.source.key ? '#ed4e22' : 'rgba(237,78,34,0.45)';
    g.fillRect(pad.l, y + rowH * 0.22, Math.max(bw, 1), rowH * 0.56);
    g.textAlign = 'left';
    g.fillStyle = v.payload > 0 ? '#eef1f6' : '#6b7586';
    g.fillText(v.payload > 0 ? `${t1(v.payload)} t · ${Math.floor(v.time / 60)}:${String(Math.round(v.time % 60)).padStart(2, '0')}` : T('cannot'), pad.l + bw + 6, mid);
  });
}

function drawSweep() {
  const canvas = $<HTMLCanvasElement>('sweep');
  const sw = SWEEPS.find((s) => s.key === sweepKey)!;
  const tx = (v: number) => (sw.log ? Math.log10(v) : v);
  const title = sweepProgress.n ? T('sweeping', { i: sweepProgress.i, n: sweepProgress.n }) : `${T(sw.label)}`;
  if (sweep.length < 2) {
    const { g } = fit(canvas);
    g.fillStyle = '#9aa4b4';
    g.fillText(title.toUpperCase(), 40, 12);
    return;
  }
  drawChart(
    canvas,
    {
      title,
      series: [
        { x: sweep.map((p) => tx(p.value)), y: sweep.map((p) => (100 * p.payload) / design.liftoffMass), color: '#ed4e22', label: T('payloadAxis') },
        { x: sweep.map((p) => tx(p.value)), y: sweep.map((p) => p.time / 60), color: '#7d8db5', label: T('timeAxis'), right: true },
      ],
      marks: [{ x: tx(design[sweepKey]), label: sw.text(design[sweepKey]) }],
      xFormat: (x) => sw.text(sw.log ? Math.pow(10, x) : x),
      yFormat: (y) => (Math.abs(y) >= 10 ? y.toFixed(0) : y.toFixed(1)),
    },
    null,
  );
}

// ---- language, about, start ----------------------------------------------------------------------------------------

function applyLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = T(el.dataset.i18n as StringKey)));
  document.querySelectorAll<HTMLElement>('[data-lang]').forEach((el) => (el.hidden = el.dataset.lang !== lang));
  $('sweep-key').innerHTML = SWEEPS.map((s) => `<option value="${s.key}" ${s.key === sweepKey ? 'selected' : ''}>${T(s.label)}</option>`).join('');
  $('trajectory').setAttribute('aria-label', T('trajectory'));
  renderControls();
  renderResult();
  drawTrajectory();
  drawCompare();
  drawSweep();
}

$('language').addEventListener('click', () => {
  lang = lang === 'en' ? 'es' : 'en';
  try {
    localStorage.setItem('afuera-lang', lang);
  } catch {}
  applyLanguage();
});
$('about-open').addEventListener('click', () => $<HTMLDialogElement>('about').showModal());
$('about-close').addEventListener('click', () => $<HTMLDialogElement>('about').close());
new ResizeObserver(() => {
  drawTrajectory();
  drawCompare();
  drawSweep();
}).observe(document.body);

applyLanguage();
run();
