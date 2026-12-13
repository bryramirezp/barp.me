// Kessler: every catalogued object on a Mapbox globe, moved by its real orbit on the GPU (layer.ts). Launch a
// constellation into a shell and see how crowded it gets; break a satellite and watch its debris spread.
import mapboxgl from 'mapbox-gl';
import { decodeCatalog, GROUPS, type Catalog } from './catalog.ts';
import { SkyLayer, type Shell } from './layer.ts';
import { perigeeKm, apogeeKm, periodMin, type MeanOrbit } from './orbits.ts';
import { occupancy, shellVolume, encountersPerDay, binOf, binFloor, BIN_KM, BINS } from './density.ts';
import { breakup, decay, IMPACTOR_KG, IMPACT_SPEED_KMS, type Fragment } from './breakup.ts';
import { STRINGS, fill, number, interval, type Lang, type StringKey } from './i18n.ts';
import stats from './catalog-stats.json';
import conjunctions from './validation-conjunctions.json';
import { renderAbout } from './about.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const RAD = Math.PI / 180;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Colours per drawn group: the catalogue's six, then fragments.
const KINDS = [...GROUPS, 'fragment'] as const;
const COLORS = ['#e8f0ff', '#6fa8ff', '#8d97a8', '#ffb46b', '#ed4e22', '#b48cff', '#ffe27a'];
const SHELL_COLOR = '#5fe0a8';
const FRAGMENT = 6;
const MASS_KG = [1000, 800, 1000, 1500, 10, 10, 1]; // assumed, by group, for breaking
const KNOWN_MASS_KG: Record<number, number> = { 25544: 420_000 }; // the International Space Station
const massOf = (k: number) => KNOWN_MASS_KG[catalog.norad[k]] ?? MASS_KG[catalog.group[k]];
const SPEEDS = [1, 60, 600, 3600, 86400, 30 * 86400];
const SPEED_LABELS = ['1×', '1 min/s', '10 min/s', '1 h/s', '1 d/s', '30 d/s'];
const MAX_DRAWN = matchMedia('(max-width: 720px)').matches ? 300_000 : 2_000_000;
const HIT_KM = 0.01; // a collision: two objects passing within 10 m, centre to centre
const NEAR_KM = 1;
/** How many times fewer close passes the real catalogue has than the random-gas estimate (scripts/kessler/count-conjunctions.ts). */
const COORDINATION = conjunctions.thresholds[0].modelPerDay / conjunctions.thresholds[0].countedPerDay;

let lang: Lang = (navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
const t = (key: StringKey) => STRINGS[lang][key];

let catalog: Catalog;
let baseBins: Float64Array; // the catalogue's time-averaged count per 10 km shell
let fragments: Fragment[] = [];
let fragmentBins: Float64Array = new Float64Array(BINS);
const shells: Shell[] = [];
let layer: SkyLayer;
let map: mapboxgl.Map | null = null;
let speedIndex = reducedMotion() ? 0 : 1;
let simTime = Date.now();
let selected = -1;
const visible = KINDS.map(() => true);
let previewing = true; // the sliders show a launch not yet made; false right after launching it
let mode: 'now' | 'future' = 'now';
let future: ReturnType<typeof import('./future-ui.ts').createFuture> | null = null;
let speedBeforeFuture = speedIndex;

// ---------- the sky ----------

function allOrbits(): { orbits: MeanOrbit[]; groups: number[] } {
  return { orbits: [...catalog.orbits, ...fragments.map(f => f.orbit)], groups: [...catalog.group, ...fragments.map(() => FRAGMENT)] };
}

function refreshObjects() {
  const { orbits, groups } = allOrbits();
  layer.setObjects(orbits, groups);
  fragmentBins = occupancy(fragments.map(f => f.orbit));
  renderLegend();
  renderLaunch();
}

let last = performance.now(), decayCarry = 0, lastDecay = 0, fallen = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.25, (now - last) / 1000);
  last = now;
  simTime += elapsed * 1000 * SPEEDS[speedIndex];
  layer.time = simTime;
  decayCarry += elapsed * SPEEDS[speedIndex];
  if (fragments.length && now - lastDecay > 1000) decayFragments(now);
  updateClock();
}

/** Drag on the fragments, once a real second, for the simulated time since the last time. */
function decayFragments(now: number) {
  const seconds = decayCarry;
  decayCarry = 0;
  lastDecay = now;
  if (seconds <= 0) return;
  const selectedFragment = selected >= catalog.count ? selected - catalog.count : -1;
  let newSelected = -1;
  const kept: Fragment[] = [];
  fragments.forEach((f, k) => {
    const next = decay(f, simTime, seconds);
    if (!next) return;
    if (k === selectedFragment) newSelected = catalog.count + kept.length;
    kept.push(next);
  });
  const down = fragments.length - kept.length;
  fragments = kept;
  if (selectedFragment >= 0) select(newSelected);
  refreshObjects();
  fallen += down;
  // A quieter message than the breakup's: shown only once that one has gone.
  if (down > 0 && !$('#status').textContent) announce(fill(t('down'), { n: number(fallen, lang) }), 4000);
}

// ---------- map ----------

const restingZoom = () => Math.max(0.4, Math.log2((0.62 * Math.min(innerHeight || 700, (innerWidth || 700) * 1.2) * Math.PI) / 512));

function initMap(token: string): boolean {
  if (!token.startsWith('pk.')) return false;
  try {
    map = new mapboxgl.Map({
      container: 'map', accessToken: token, style: 'mapbox://styles/mapbox/dark-v11', projection: 'globe',
      center: [-70, 10], zoom: restingZoom(), minZoom: 0, maxZoom: 4.5, attributionControl: false, language: lang,
    });
  } catch { map = null; return false; }
  map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
  map.on('style.load', () => {
    map!.setFog({ color: 'rgb(14, 18, 30)', 'high-color': 'rgb(24, 40, 90)', 'horizon-blend': 0.02, 'space-color': 'rgb(3, 4, 8)', 'star-intensity': 0.35 });
    map!.addLayer(layer);
  });
  map.on('error', e => console.warn('Mapbox:', e.error?.message));
  // A click (not a drag) picks the nearest dot.
  let down: { x: number; y: number } | null = null;
  const canvas = map.getCanvasContainer();
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down = null; return; }
    down = null;
    if (mode !== 'now') return;
    const box = map!.getContainer().getBoundingClientRect(); // the canvas container itself has no height
    select(layer.pick(e.clientX - box.left, e.clientY - box.top, box.width, box.height, e.pointerType === 'touch' ? 24 : 14));
  });
  return true;
}

// ---------- selecting and breaking ----------

function select(index: number) {
  selected = index;
  layer.selected = index;
  renderInfo();
}

function renderInfo() {
  const card = $('#info');
  card.hidden = selected < 0;
  if (selected < 0) return;
  const isFragment = selected >= catalog.count;
  const o = isFragment ? fragments[selected - catalog.count].orbit : catalog.orbits[selected];
  const group = isFragment ? FRAGMENT : catalog.group[selected];
  $('#info-name').textContent = isFragment ? `${t('fragment')} · ${Math.round(fragments[selected - catalog.count].sizeM * 100)} cm` : catalog.names[selected];
  $('#info-id').textContent = isFragment ? '' : `NORAD ${catalog.norad[selected]}`;
  $('#info-kind').textContent = t(KINDS[group] as StringKey);
  $('#info-kind').style.setProperty('--dot', COLORS[group]);
  $('#info-orbit').textContent = `${fill(t('perigeeApogee'), { p: number(perigeeKm(o), lang), a: number(apogeeKm(o), lang) })} · ${fill(t('inclinationShort'), { i: number(o.i / RAD, lang, 1) })}`;
  const minutes = periodMin(o);
  $('#info-period').textContent = minutes < 180 ? `${number(minutes, lang, 1)} min` : `${number(minutes / 60, lang, 1)} h`;
  $('#break').hidden = isFragment;
  $('#info-mass').textContent = isFragment ? '' : fill(t('assumedMass'), { m: number(massOf(selected), lang), i: IMPACTOR_KG, v: IMPACT_SPEED_KMS });
}

function breakSelected() {
  if (selected < 0 || selected >= catalog.count) return;
  const k = selected, name = catalog.names[k];
  const { fragments: pieces, produced, catastrophic } = breakup(catalog.orbits[k], simTime, massOf(k));
  fragments = fragments.concat(pieces);
  fallen = 0;
  select(-1);
  refreshObjects();
  if (speedIndex < 3 && pieces.length > 20) setSpeed(3);
  announce(fill(t(catastrophic ? (pieces.length > 20 ? 'broken' : 'brokenSmall') : 'cratered'), { name, n: number(produced, lang) }), 8000);
}

// ---------- launching ----------

const countFromSlider = (v: number) => { const raw = 10 ** v; const step = 10 ** Math.floor(Math.log10(raw)); return Math.round(raw / step * 2) / 2 * step; };

function launchInputs() {
  return {
    altitudeKm: Number($<HTMLInputElement>('#altitude').value),
    inclination: Number($<HTMLInputElement>('#inclination').value),
    count: previewing ? countFromSlider(Number($<HTMLInputElement>('#count').value)) : 0,
  };
}

/** "one every 40 s", or "12 every second" when faster. */
function often(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '';
  return seconds >= 1 ? fill(t('every'), { t: interval(seconds, lang) }) : fill(t('perSecond'), { n: number(1 / seconds, lang, 1 / seconds < 10 ? 1 : 0) });
}

/** Everything in a 10 km shell: the catalogue, the fragments and the launched constellations, plus an extra one. */
function shellCount(bin: number, extra?: { altitudeKm: number; count: number }) {
  let n = baseBins[bin] + fragmentBins[bin];
  for (const s of shells) if (binOf(s.altitudeKm) === bin) n += s.count;
  if (extra && binOf(extra.altitudeKm) === bin) n += extra.count;
  return n;
}

function renderLaunch() {
  if (!catalog) return;
  const input = launchInputs(), bin = binOf(input.altitudeKm), low = binFloor(bin), volume = shellVolume(low, low + BIN_KM);
  $('#altitude-value').textContent = `${number(input.altitudeKm, lang)} km`;
  $('#inclination-value').textContent = `${input.inclination}°`;
  $('#count-value').textContent = number(countFromSlider(Number($<HTMLInputElement>('#count').value)), lang);
  const now = shellCount(bin), after = shellCount(bin, input);
  $('#shell-now').textContent = number(Math.round(now), lang);
  $('#shell-after').textContent = number(Math.round(after), lang);
  const near = encountersPerDay(after, volume, NEAR_KM), hits = encountersPerDay(after, volume, HIT_KM) * 365.25;
  $('#close-calls').textContent = number(near, lang, near < 10 ? 1 : 0);
  $('#close-every').textContent = often(86400 / near);
  $('#collisions').textContent = number(hits, lang, hits < 10 ? 2 : 0);
  $('#collision-every').textContent = often((365.25 * 86400) / hits);
  $('#random-note').textContent = fill(t('randomNote'), { k: number(Math.round(COORDINATION), lang) });
  renderScale(input.count);
}

const SCALE_COLORS = { today: '#e8f0ff', tracked: '#ed4e22', filed: '#ffb46b', mit: '#b48cff', you: '#5fe0a8' };

/** The log scale from a thousand to a hundred million satellites, with the real reference points listed below it. */
function renderScale(pending: number) {
  const launched = shells.reduce((s, x) => s + x.count, 0);
  const you = stats.counts.working + stats.counts.starlink + launched + pending;
  const marks: [keyof typeof SCALE_COLORS, string, number, string?][] = [
    ['today', t('markWorking'), stats.counts.working + stats.counts.starlink],
    ['tracked', t('markTracked'), stats.drawn],
    ['filed', t('markFiled'), 1_000_000, '+'],
    ['mit', t('markMit'), 12_600_000],
    ['you', t('markYou'), you],
  ];
  const at = (n: number) => `${Math.max(0, Math.min(100, ((Math.log10(n) - 3) / 5) * 100))}%`;
  const short = (n: number) => (n >= 1e6 ? `${number(n / 1e6, lang, n < 1e8 ? 1 : 0)} M` : n >= 1e3 ? `${number(n / 1e3, lang, n < 1e4 ? 1 : 0)} k` : number(n, lang));
  const ticks = [3, 4, 5, 6, 7, 8].map(p => {
    const tick = document.createElement('span');
    tick.className = 'tick';
    tick.style.left = at(10 ** p);
    tick.textContent = short(10 ** p);
    return tick;
  });
  const dots = marks.map(([kind, label, n]) => {
    const dot = document.createElement('span');
    dot.className = `dot ${kind}`;
    dot.style.left = at(n);
    dot.style.setProperty('--dot', SCALE_COLORS[kind]);
    dot.title = `${label}: ${number(n, lang)}`;
    return dot;
  });
  $('#scale').replaceChildren(...ticks, ...dots);
  $('#scale-list').replaceChildren(...marks.map(([kind, label, n, suffix]) => {
    const row = document.createElement('li');
    row.className = kind;
    row.style.setProperty('--dot', SCALE_COLORS[kind]);
    row.innerHTML = '<i aria-hidden="true"></i><b class="mono"></b><span></span>';
    row.children[1].textContent = `${n >= 1e6 ? short(n) : number(n, lang)}${suffix ?? ''}`;
    row.children[2].textContent = label;
    return row;
  }));
}

function launch() {
  const input = launchInputs();
  if (!input.count) return;
  const shell: Shell = { altitudeKm: input.altitudeKm, inclination: input.inclination * RAD, count: input.count, launchedMs: simTime, color: SHELL_COLOR };
  const drawnSoFar = shells.reduce((s, x) => s + Math.min(x.count, MAX_DRAWN), 0);
  const { drawn } = layer.addShell(shell, Math.max(10_000, MAX_DRAWN - drawnSoFar));
  shells.push(shell);
  previewing = false;
  $('#clear').hidden = false;
  const message = fill(t('launched'), { n: number(input.count, lang), h: number(input.altitudeKm, lang) });
  announce(drawn < input.count ? `${message} ${fill(t('drawnNote'), { k: number(Math.round(input.count / drawn), lang) })}` : message, 6000);
  renderLegend();
  renderLaunch();
}

function clearShells() {
  layer.clearShells();
  shells.length = 0;
  $('#clear').hidden = true;
  renderLegend();
  renderLaunch();
}

// ---------- interface ----------

function renderLegend() {
  const counts = KINDS.map((_, g) => (g === FRAGMENT ? fragments.length : catalog ? stats.counts[GROUPS[g] as keyof typeof stats.counts] : 0));
  const items = KINDS.map((kind, g) => {
    if (g === FRAGMENT && !fragments.length) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.setAttribute('aria-pressed', String(visible[g]));
    button.style.setProperty('--dot', COLORS[g]);
    button.innerHTML = '<i aria-hidden="true"></i><span></span><span class="mono"></span>';
    button.children[1].textContent = t(kind as StringKey);
    button.children[2].textContent = number(counts[g], lang);
    button.addEventListener('click', () => { visible[g] = !visible[g]; layer.visible = [...visible]; renderLegend(); });
    return button;
  }).filter((b): b is HTMLButtonElement => b !== null);
  if (shells.length) {
    const chip = document.createElement('span');
    chip.className = 'chip static';
    chip.style.setProperty('--dot', SHELL_COLOR);
    chip.innerHTML = '<i aria-hidden="true"></i><span></span><span class="mono"></span>';
    chip.children[1].textContent = t('shell');
    chip.children[2].textContent = number(shells.reduce((s, x) => s + x.count, 0), lang);
    items.push(chip as unknown as HTMLButtonElement);
  }
  $('#legend').replaceChildren(...items);
}

// ---------- now and the future ----------

async function setMode(next: 'now' | 'future') {
  if (next === mode || !catalog) return;
  mode = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>('#mode button')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  const inFuture = mode === 'future';
  if (inFuture) { select(-1); speedBeforeFuture = speedIndex; setSpeed(reducedMotion() ? 0 : 1); }
  else setSpeed(speedBeforeFuture);
  for (const id of ['#launch', '#timebar', '#legend', '.instruction']) $(id).hidden = inFuture;
  $('#future').hidden = !inFuture;
  $('#yearbar').hidden = !inFuture;
  applyLanguage();
  if (inFuture) {
    if (!future) {
      const { createFuture } = await import('./future-ui.ts');
      future = createFuture({ layer, catalog, lang: () => lang, reducedMotion });
      if (matchMedia('(min-width: 721px)').matches) ($('#future') as HTMLDetailsElement).open = true;
    }
    if (mode === 'future') future.enter();
  } else future?.exit();
}

function setSpeed(index: number) {
  speedIndex = index;
  for (const button of document.querySelectorAll<HTMLButtonElement>('#speeds button')) button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === index));
}

let clockText = '';
function updateClock() {
  const date = new Date(simTime);
  const text = `${date.toLocaleDateString(lang === 'es' ? 'es-CL' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} · ${date.toISOString().slice(11, 19)} UTC`;
  if (text !== clockText) { clockText = text; $('#clock').textContent = text; }
}

let announceTimer = 0;
function announce(message: string, ms = 3500) {
  $('#status').textContent = message;
  clearTimeout(announceTimer);
  if (message) announceTimer = window.setTimeout(() => { $('#status').textContent = ''; }, ms);
}

function applyLanguage() {
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) node.textContent = t(node.dataset.i18n as StringKey);
  for (const node of document.querySelectorAll<HTMLElement>('[data-lang]')) node.hidden = node.dataset.lang !== lang;
  $('#language').textContent = t('language');
  if (mode === 'future') {
    $('[data-i18n="kicker"]').textContent = t('futureKicker');
    $('#question').textContent = t('futureQuestion');
    $('#lede').textContent = t('futureLede');
  } else $('#lede').textContent = fill(t('lede'), { all: number(stats.drawn, lang), working: number(stats.counts.working + stats.counts.starlink, lang), starlink: number(stats.counts.starlink, lang) });
  const age = Date.now() - Date.parse(stats.fetched);
  $('#data-age').textContent = age > 3 * 86400e3 ? fill(t('orbitsFrom'), { date: new Date(stats.fetched).toLocaleDateString(lang === 'es' ? 'es-CL' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }) : '';
  map?.setLanguage?.(lang);
  clockText = '';
  if (catalog) { renderLegend(); renderLaunch(); renderInfo(); }
  if (mode === 'future') future?.render();
}

function bindControls() {
  $('#language').addEventListener('click', () => { lang = lang === 'en' ? 'es' : 'en'; applyLanguage(); });
  const about = $<HTMLDialogElement>('#about');
  $('#about-open').addEventListener('click', () => about.showModal());
  $('#about-close').addEventListener('click', () => about.close());
  about.addEventListener('click', e => { if (e.target === about) about.close(); });
  $('#speeds').replaceChildren(...SPEEDS.map((_, k) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.speed = String(k);
    button.textContent = k === 0 ? t('live') : SPEED_LABELS[k];
    if (k === 0) button.dataset.i18n = 'live';
    button.addEventListener('click', () => setSpeed(k));
    return button;
  }));
  setSpeed(speedIndex);
  $('#now').addEventListener('click', () => { simTime = Date.now(); setSpeed(0); });
  for (const id of ['#altitude', '#inclination', '#count']) $(id).addEventListener('input', () => { previewing = true; renderLaunch(); });
  $('#mode').addEventListener('click', e => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
    if (button) void setMode(button.dataset.mode as 'now' | 'future');
  });
  $('#launch-button').addEventListener('click', launch);
  $('#clear').addEventListener('click', clearShells);
  $('#break').addEventListener('click', breakSelected);
  $('#info-close').addEventListener('click', () => select(-1));
  addEventListener('keydown', e => { if (e.key === 'Escape' && selected >= 0 && !about.open) select(-1); });
  if (matchMedia('(min-width: 721px)').matches) ($('#launch') as HTMLDetailsElement).open = true;
}

// ---------- start ----------

async function loadCatalog(): Promise<Catalog> {
  const response = await fetch('/kessler/catalog.bin.gz');
  if (!response.ok) throw new Error('catalog');
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return decodeCatalog(bytes);
}

async function main() {
  renderAbout();
  applyLanguage();
  bindControls();
  const note = (key: StringKey) => { $('#map-note').textContent = t(key); $('#map-note').hidden = false; };
  try { catalog = await loadCatalog(); } catch { note('loadFailed'); return; }
  baseBins = occupancy(catalog.orbits);
  layer = new SkyLayer();
  layer.colors = COLORS;
  layer.visible = [...visible];
  layer.time = simTime;
  layer.setObjects(catalog.orbits, Array.from(catalog.group));
  renderLegend();
  renderLaunch();
  if (!document.createElement('canvas').getContext('webgl2')) { note('noGl'); return; }
  if (!initMap(import.meta.env.PUBLIC_MAPBOX_TOKEN ?? '')) { note('noToken'); return; }
  requestAnimationFrame(frame);
  // A light hook for checking the sky from the browser console.
  Object.assign(window, { kessler: { get time() { return simTime; }, set time(v: number) { simTime = v; }, layer, catalog, get fragments() { return fragments; }, map, select, setSpeed, setMode } });
}

main();
