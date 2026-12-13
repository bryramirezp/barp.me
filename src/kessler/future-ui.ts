// The future mode: runs a scenario in a worker (future-worker.ts), plays it year by year on the globe and in a chart.
import type { SkyLayer } from './layer.ts';
import type { Catalog } from './catalog.ts';
import { perigeeKm } from './orbits.ts';
import { SHELLS, SHELL_KM, LOW_KM } from './future.ts';
import { ANNOUNCED } from './scenarios.ts';
import type { FutureReply, FutureRequest } from './future-worker.ts';
import { STRINGS, fill, number, type Lang, type StringKey } from './i18n.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const SVG = 'http://www.w3.org/2000/svg';
const RAD = Math.PI / 180;
const YEARS = 50;
const KINDS = ['futureWorking', 'futureDerelict', 'futureDebris'] as const;
/** Working, derelict, debris: checked for colour-blind separation against the panel (dataviz validate_palette, dark). */
export const FUTURE_COLORS = ['#5b95ee', '#b88a2a', '#d9447a'];
const YEARS_PER_SECOND = 2.5;
const MAX_DRAWN = matchMedia('(max-width: 720px)').matches ? 150_000 : 400_000;
const ANNOUNCED_TOTAL = ANNOUNCED.reduce((s, c) => s + c.satellites, 0);

type Kind = FutureRequest['kind'];

export interface FutureHost {
  layer: SkyLayer;
  catalog: Catalog;
  lang: () => Lang;
  reducedMotion: () => boolean;
}

/** Deterministic noise in [0, 1) for a point's place in its shell, so a shell fills in place as its count grows. */
const noise = (a: number, b: number, c: number) => { const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); };

export function createFuture(host: FutureHost) {
  const t = (key: StringKey) => STRINGS[host.lang()][key];
  const fmt = (n: number, digits = 0) => number(n, host.lang(), digits);
  const worker = new Worker(new URL('./future-worker.ts', import.meta.url), { type: 'module' });
  let kind: Kind = 'today';
  let result: FutureReply | null = null;
  let requestId = 0;
  let year = 0; // fractional index into result.years
  let playing = false;
  let touched = false; // the reader moved the year themself: no autoplay on the next result
  let scale = 1;
  let points = new Float32Array(0);
  let lastDrawn = -1;
  const visible = [true, true, true];

  // Inclinations of today's objects in low orbit, by kind: 32 quantiles each, for drawing the scenario's objects.
  const kindOf = [0, 0, 1, 1, 2, 2];
  const lists: number[][] = [[], [], []];
  host.catalog.orbits.forEach((o, k) => { if (perigeeKm(o) < 2000) lists[kindOf[host.catalog.group[k]]].push(o.i); });
  const inclinations = lists.map(list => { list.sort((a, b) => a - b); return Array.from({ length: 32 }, (_, q) => list[Math.floor(((q + 0.5) / 32) * list.length)] ?? 53 * RAD); });

  worker.onmessage = (event: MessageEvent<FutureReply>) => {
    if (event.data.id !== requestId) return;
    result = event.data;
    $('#future').classList.remove('busy');
    const totals = result.years.map((_, y) => [0, 1, 2].reduce((s, k) => s + shellSum(y, k), 0));
    scale = 1 / Math.max(1, Math.ceil(Math.max(...totals) / MAX_DRAWN)); // one dot per a whole number of objects
    host.layer.initFuture(Math.ceil(Math.max(...totals) * scale) + SHELLS * 3 * 2, inclinations, FUTURE_COLORS);
    host.layer.setFutureKinds(visible);
    points = new Float32Array((Math.ceil(Math.max(...totals) * scale) + SHELLS * 3 * 2) * 3);
    lastDrawn = -1;
    year = Math.min(year, result.years.length - 1);
    $<HTMLInputElement>('#year').max = String(result.years.length - 1);
    if (!touched && !host.reducedMotion()) { year = 0; setPlaying(true); } else if (!touched) year = result.years.length - 1;
    render();
  };

  const shellSum = (y: number, k: number) => { let n = 0; const base = (y * 3 + k) * SHELLS; for (let s = 0; s < SHELLS; s++) n += result!.shells[base + s]; return n; };

  function run() {
    requestId++;
    $('#future').classList.add('busy');
    $('#future-status').textContent = t('running');
    const request: FutureRequest = { id: requestId, kind, years: YEARS };
    if (kind === 'custom') request.custom = customInputs();
    worker.postMessage(request);
  }

  const constellationFrom = (v: number) => { const raw = 10 ** v; const step = 10 ** Math.floor(Math.log10(raw)); return Math.round(raw / step * 2) / 2 * step; };
  function customInputs() {
    return {
      growth: Number($<HTMLInputElement>('#growth').value) / 100,
      constellation: constellationFrom(Number($<HTMLInputElement>('#constellation').value)),
      altitudeKm: Number($<HTMLInputElement>('#future-altitude').value),
      disposal: Number($<HTMLInputElement>('#disposal').value) / 100,
    };
  }

  // ---------- the globe ----------

  /** Fills the layer with the objects of a fractional year, one dot per 1/scale objects. */
  function drawSky() {
    if (!result) return;
    const y0 = Math.floor(year), y1 = Math.min(result.years.length - 1, y0 + 1), f = year - y0;
    let n = 0;
    for (let k = 0; k < 3; k++) {
      for (let s = 0; s < SHELLS; s++) {
        const a = result.shells[(y0 * 3 + k) * SHELLS + s], b = result.shells[(y1 * 3 + k) * SHELLS + s];
        const count = Math.round((a + (b - a) * f) * scale);
        for (let i = 0; i < count && n * 3 < points.length; i++, n++) {
          points[n * 3] = LOW_KM + (s + noise(s, k, i)) * SHELL_KM;
          points[n * 3 + 1] = k;
          points[n * 3 + 2] = i;
        }
      }
    }
    host.layer.setFuturePoints(points, n);
  }

  // ---------- the chart ----------

  const W = 308, H = 168, L = 40, R = 10, T = 10, B = 22;
  function drawChart() {
    const svg = $('#chart') as unknown as SVGSVGElement;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    if (!result) return;
    const ys = result.years, start = Math.floor(ys[0].year);
    const series = [ys.map(r => r.active), ys.map(r => r.derelict), ys.map(r => r.debris)];
    const all = series.flat().filter(v => v > 0);
    const lo = Math.floor(Math.log10(Math.min(...all))), hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(...all))));
    const x = (j: number) => L + (j / YEARS) * (W - L - R);
    const y = (v: number) => T + (1 - (Math.log10(Math.max(v, 10 ** lo)) - lo) / (hi - lo)) * (H - T - B);
    const add = (tag: string, attrs: Record<string, string | number>, text?: string) => {
      const node = document.createElementNS(SVG, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      if (text !== undefined) node.textContent = text;
      svg.appendChild(node);
      return node;
    };
    const short = (v: number) => (v >= 1e6 ? `${fmt(v / 1e6)} M` : v >= 1e3 ? `${fmt(v / 1e3)} k` : fmt(v));
    for (let p = lo; p <= hi; p++) {
      add('line', { x1: L, x2: W - R, y1: y(10 ** p), y2: y(10 ** p), class: 'grid' });
      add('text', { x: L - 6, y: y(10 ** p) + 3.5, class: 'axis', 'text-anchor': 'end' }, short(10 ** p));
    }
    for (let j = 0; j <= YEARS; j += 10) add('text', { x: x(j), y: H - 6, class: 'axis', 'text-anchor': j === 0 ? 'start' : j === YEARS ? 'end' : 'middle' }, String(start + j));
    if (result.noReturn !== null) {
      const j = result.noReturn - start;
      add('line', { x1: x(j), x2: x(j), y1: T, y2: H - B, class: 'no-return' });
      add('text', { x: x(j) + (j > YEARS - 12 ? -4 : 4), y: T + 9, class: 'axis no-return-label', 'text-anchor': j > YEARS - 12 ? 'end' : 'start' }, `${t('noReturnMark')} ${result.noReturn}`);
    }
    series.forEach((values, k) => {
      if (!visible[k]) return;
      add('polyline', { points: values.map((v, j) => `${x(j).toFixed(1)},${y(v).toFixed(1)}`).join(' '), class: 'series', stroke: FUTURE_COLORS[k] });
    });
    add('line', { x1: x(year), x2: x(year), y1: T, y2: H - B, class: 'now-line' });
    series.forEach((values, k) => {
      if (!visible[k]) return;
      const v = values[Math.round(year)];
      add('circle', { cx: x(year), cy: y(v), r: 3.5, fill: FUTURE_COLORS[k], class: 'now-dot' });
    });
    svg.setAttribute('aria-label', `${t('chartTitle')}: ${KINDS.map((key, k) => `${t(key)} ${fmt(series[k][0])} → ${fmt(series[k].at(-1)!)}`).join('; ')}`);
  }

  /** Hover: the nearest year's values in a tooltip; a click moves the year there. */
  function yearAt(event: PointerEvent) {
    const box = ($('#chart') as unknown as SVGSVGElement).getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    return Math.max(0, Math.min(result ? result.years.length - 1 : 0, Math.round(((px - L) / (W - L - R)) * YEARS)));
  }
  function showTip(event: PointerEvent) {
    if (!result) return;
    const j = yearAt(event), r = result.years[j], tip = $('#chart-tip');
    tip.hidden = false;
    const rows = [r.active, r.derelict, r.debris].map((v, k) => {
      const row = document.createElement('div');
      row.innerHTML = '<i aria-hidden="true"></i><b class="mono"></b><span></span>';
      (row.children[0] as HTMLElement).style.background = FUTURE_COLORS[k];
      row.children[1].textContent = fmt(v);
      row.children[2].textContent = t(KINDS[k]);
      return row;
    });
    const head = document.createElement('p');
    head.className = 'mono';
    head.textContent = String(Math.floor(r.year));
    tip.replaceChildren(head, ...rows);
    const box = $('#chart-wrap').getBoundingClientRect();
    const left = event.clientX - box.left;
    tip.style.left = `${Math.min(box.width - 170, Math.max(0, left + 12))}px`;
  }

  // ---------- readouts ----------

  function renderLegend() {
    if (!result) return;
    const j = Math.round(year), r = result.years[j];
    $('#chart-legend').replaceChildren(...[r.active, r.derelict, r.debris].map((v, k) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'key';
      button.setAttribute('aria-pressed', String(visible[k]));
      button.style.setProperty('--dot', FUTURE_COLORS[k]);
      button.innerHTML = '<i aria-hidden="true"></i><b class="mono"></b><span></span>';
      button.children[1].textContent = fmt(v);
      button.children[2].textContent = t(KINDS[k]);
      button.addEventListener('click', () => { visible[k] = !visible[k]; host.layer.setFutureKinds(visible); render(); });
      return button;
    }));
  }

  function renderReadout() {
    if (!result) return;
    const j = Math.round(year), r = result.years[j], label = Math.floor(r.year), start = Math.floor(result.years[0].year);
    let sum = 0;
    for (let k = 1; k <= j; k++) sum += result.years[k].collisions;
    const digits = (v: number) => (v < 10 ? 1 : 0);
    $('#year-value').textContent = String(label);
    $<HTMLInputElement>('#year').value = String(year);
    $('#collisions-in-label').textContent = fill(t('collisionsIn'), { y: label });
    $('#collisions-in').textContent = j ? fmt(r.collisions, digits(r.collisions)) : '–';
    $('#collisions-since-label').textContent = fill(t('collisionsSince'), { y: start });
    $('#collisions-since').textContent = fmt(sum, digits(sum));
    $('#lost-in-label').textContent = fill(t('lostIn'), { y: label });
    $('#lost-in').textContent = j ? fmt(r.activeLost, digits(r.activeLost)) : '–';
    $('#no-return').textContent = result.noReturn !== null ? String(result.noReturn) : fill(t('noReturnNone'), { y: Math.floor(result.years.at(-1)!.year) });
    $('#no-return').classList.toggle('reached', result.noReturn !== null && label >= result.noReturn);
    const name = t(kind === 'today' ? 'scenarioToday' : kind === 'announced' ? 'scenarioAnnounced' : 'scenarioCustom');
    $('#future-summary').textContent = result.noReturn !== null ? `${name} · ${t('noReturnMark')} ${result.noReturn}` : name;
    const notes = [scale < 1 ? fill(t('oneDotPer'), { k: fmt(Math.round(1 / scale)) }) : t('everyDot')];
    if (result.collapsedAt !== null) notes.unshift(fill(t('collapsed'), { y: result.collapsedAt }));
    $('#future-status').textContent = notes.join(' ');
  }

  function renderScenario() {
    for (const button of document.querySelectorAll<HTMLButtonElement>('#scenarios button')) button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
    $('#custom').hidden = kind !== 'custom';
    const today = result?.years[0].launches ?? 4200;
    $('#scenario-note').textContent = kind === 'today' ? fill(t('scenarioTodayNote'), { n: fmt(Math.round(today / 100) * 100) })
      : kind === 'announced' ? fill(t('scenarioAnnouncedNote'), { n: fmt(ANNOUNCED_TOTAL) }) : t('scenarioCustomNote');
    const c = customInputs();
    $('#growth-value').textContent = fill(t('perYear'), { n: fmt(c.growth * 100) });
    $('#constellation-value').textContent = fmt(c.constellation);
    $('#future-altitude-value').textContent = `${fmt(c.altitudeKm)} km`;
    $('#disposal-value').textContent = `${fmt(c.disposal * 100)} %`;
  }

  function render() {
    renderScenario();
    if (!result) return;
    renderLegend();
    renderReadout();
    drawChart();
    const drawn = Math.round(year * 10);
    if (drawn !== lastDrawn) { lastDrawn = drawn; drawSky(); }
  }

  // ---------- time ----------

  function setPlaying(on: boolean) {
    playing = on;
    $('#play').textContent = t(on ? 'pause' : 'play');
    $('#play').setAttribute('aria-pressed', String(on));
  }

  let last = 0;
  function tick(now: number) {
    if (active) requestAnimationFrame(tick);
    const elapsed = last ? Math.min(0.25, (now - last) / 1000) : 0;
    last = now;
    if (!playing || !result) return;
    const end = result.years.length - 1;
    year = Math.min(end, year + elapsed * YEARS_PER_SECOND);
    if (year >= end) setPlaying(false);
    render();
  }

  // ---------- controls ----------

  let pending = 0;
  $('#scenarios').addEventListener('click', e => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-kind]');
    if (!button || button.dataset.kind === kind) return;
    kind = button.dataset.kind as Kind;
    touched = false;
    render();
    run();
  });
  for (const id of ['#growth', '#constellation', '#future-altitude', '#disposal']) {
    $(id).addEventListener('input', () => { renderScenario(); clearTimeout(pending); pending = window.setTimeout(run, 300); });
  }
  $('#play').addEventListener('click', () => {
    if (!result) return;
    if (!playing && year >= result.years.length - 1) year = 0;
    touched = true;
    setPlaying(!playing);
  });
  $('#year').addEventListener('input', () => { touched = true; setPlaying(false); year = Number($<HTMLInputElement>('#year').value); render(); });
  const wrap = $('#chart-wrap');
  wrap.addEventListener('pointermove', e => showTip(e));
  wrap.addEventListener('pointerleave', () => { $('#chart-tip').hidden = true; });
  wrap.addEventListener('click', e => { if (!result) return; touched = true; setPlaying(false); year = yearAt(e as PointerEvent); render(); });

  let active = false;
  return {
    enter() {
      active = true;
      host.layer.mode = 'future';
      if (!result && requestId === 0) run();
      last = 0;
      requestAnimationFrame(tick);
      render();
    },
    exit() { active = false; setPlaying(false); host.layer.mode = 'now'; },
    render() { if (result) setPlaying(playing); render(); },
  };
}
