// Sonami: press and hold a fault (a plate boundary) to break it; the longer the hold, the longer the rupture and the
// larger the earthquake. The tsunami model (solver-gpu.ts) carries the wave across the globe, and each coastal city
// lights up with the time the wave took to reach it.
import mapboxgl from 'mapbox-gl';
import { COLS, ROWS, decodeDepth, stableTimeStep, nearestWetCell, rowOf, colOf } from './grid.ts';
import { initialSurface, type FaultSegment } from './okada.ts';
import { EVENTS, type QuakeEvent } from './events.ts';
import { loadFaults, nearestFault, rupture, magnitudeRange, platesAt, faultFeatures, type Fault, type Rupture, type Snap } from './faults.ts';
import { plateLabel } from './plates.ts';
import { PLACES } from './places.ts';
import { GpuTsunami, type ViewMode } from './solver-gpu.ts';
import { STRINGS, duration, type Lang, type StringKey } from './i18n.ts';
import { renderValidation } from './validation.ts';

const HORIZON = 24 * 3600; // s of simulated time per run
const SPEED = 3600; // simulated seconds per real second
const HOLD_MS = 2600; // holding this long sweeps a fault's whole magnitude range
const REACH_PX = 36; // a press snaps to the nearest fault this close on screen
const MOVE_TOLERANCE = 8; // px: moving further turns the press into a drag of the globe
const FRESH_MS = 1800; // a city just reached by the wave stays highlighted this long
const MERCATOR_LAT = 85.051129;
const RAD = Math.PI / 180;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const atmosphere = { color: 'rgb(18, 24, 38)', 'high-color': 'rgb(28, 56, 120)', 'horizon-blend': 0.03, 'space-color': 'rgb(4, 5, 10)', 'star-intensity': 0.55 };

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

type Phase = 'idle' | 'running' | 'paused' | 'done';

let lang: Lang = (navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
const t = (key: StringKey) => STRINGS[lang][key];

let depth: Float32Array;
let sim: GpuTsunami;
let map: mapboxgl.Map | null = null;
let event: QuakeEvent | null = null;
let eta0: Float32Array;
let phase: Phase = 'idle';
let mode: ViewMode = 'wave';
let placeCells: number[] = [];
let reached: Float32Array; // arrival time per place, -1 until the wave gets there
let freshUntil: Float64Array;
let faults: Fault[] = [];
let holdTrace: [number, number][] | null = null; // the rupture growing under a held press

// ---------- data ----------

async function loadDepth(): Promise<Float32Array> {
  const response = await fetch('/sonami/ocean-depth-0p25.u16.gz');
  if (!response.ok) throw new Error('grid');
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return decodeDepth(bytes);
}

/** Surface projection of a fault plane: four corners as [lon, lat]. */
function ruptureOutline(s: FaultSegment): [number, number][] {
  const st = s.strike * RAD, halfL = s.lengthKm / 2, halfW = (s.widthKm * Math.cos(s.dip * RAD)) / 2;
  const at = (along: number, down: number): [number, number] => {
    const east = along * Math.sin(st) + down * Math.cos(st), north = along * Math.cos(st) - down * Math.sin(st);
    return [s.lon + east / (111.2 * Math.cos(s.lat * RAD)), s.lat + north / 111.2];
  };
  return [at(-halfL, -halfW), at(halfL, -halfW), at(halfL, halfW), at(-halfL, halfW), at(-halfL, -halfW)];
}

// ---------- the run ----------

function startEvent(next: QuakeEvent) {
  event = next;
  eta0 = initialSurface(depth, event.segments);
  sim.load(eta0);
  if (event.id === 'custom') {
    let lift = 0;
    for (const v of eta0) lift = Math.max(lift, Math.abs(v));
    if (lift < 0.01) announce(t('noTsunami'), 7000);
    else if (lift < 0.3) announce(t('smallTsunami').replace('{cm}', String(Math.round(lift * 100))), 7000);
    else announce('');
  }
  reached.fill(-1);
  freshUntil.fill(0);
  mode = 'wave';
  phase = 'running';
  const url = new URL(location.href);
  if (event.id === 'custom') url.searchParams.delete('event'); else url.searchParams.set('event', event.id);
  history.replaceState(null, '', url);
  sim.render(mode);
  readArrivals();
  renderRupture();
  renderPlaces();
  updateBar();
  refreshWave();
}

/** Reads the model's arrival time at every city; true when one was reached since the last read. */
function readArrivals(): boolean {
  const probes = sim.readProbes(), now = performance.now();
  let changed = false;
  for (let k = 0; k < PLACES.length; k++) {
    const arrival = placeCells[k] >= 0 ? probes[k * 4 + 2] : -1;
    if (arrival >= 0 && reached[k] < 0) { reached[k] = arrival; freshUntil[k] = arrival > 0 ? now + FRESH_MS : 0; changed = true; }
  }
  return changed;
}

let last = performance.now(), carry = 0, lastFresh = false;
function frame(now: number) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (phase !== 'running') return;
  carry += (elapsed * SPEED) / sim.dt;
  const steps = Math.min(Math.floor(carry), Math.ceil((HORIZON - sim.time) / sim.dt), 80);
  carry -= Math.floor(carry);
  if (steps > 0) {
    sim.step(steps);
    sim.render(mode);
    if (!map) flatRedraw();
    const fresh = freshUntil.some(until => until > now);
    if (readArrivals() || fresh !== lastFresh) renderPlaces();
    lastFresh = fresh;
  }
  if (sim.time >= HORIZON) finish();
  updateClock();
}

function finish() {
  phase = 'done';
  mode = 'peak';
  sim.render(mode);
  freshUntil.fill(0);
  renderPlaces();
  updateBar();
  refreshWave();
}

// ---------- map ----------

let waveSource: mapboxgl.CanvasSource | null = null;
let waveIdle = 0;
/** Mapbox re-reads the model's canvas only while the source plays: during the run, or for one frame after. */
function refreshWave() {
  if (!map || !waveSource) { flatRedraw(); return; }
  waveSource.play();
  cancelAnimationFrame(waveIdle);
  if (phase !== 'running') map.once('render', () => { waveIdle = requestAnimationFrame(() => { if (phase !== 'running') waveSource?.pause(); }); });
}

// The whole globe in view, a little larger than the screen's shorter side, so the faults on it are visible.
const restingZoom = () => Math.max(0.6, Math.log2((1.15 * Math.min(innerHeight || 700, (innerWidth || 700) * 1.35) * Math.PI) / 512) - 0.2);
type GeoData = Parameters<mapboxgl.GeoJSONSource['setData']>[0];
const emptyCollection = (): GeoData => ({ type: 'FeatureCollection', features: [] });

function initMap(token: string): boolean {
  if (!token.startsWith('pk.')) return false;
  const start = EVENTS.find(e => e.id === new URLSearchParams(location.search).get('event'));
  try {
    map = new mapboxgl.Map({
      container: 'map', accessToken: token, style: 'mapbox://styles/mapbox/dark-v11', projection: 'globe',
      center: start?.epicentre ?? [-100, -15], zoom: restingZoom(), maxZoom: 8, attributionControl: false, language: lang,
      doubleClickZoom: false,
    });
  } catch { map = null; return false; }
  map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
  map.on('style.load', () => {
    if (!map) return;
    map.setFog(atmosphere);
    const labels = map.getStyle()?.layers?.find(layer => layer.type === 'symbol')?.id;
    map.addSource('sonami-wave', {
      type: 'canvas', canvas: sim.canvas, animate: false,
      coordinates: [[-180, MERCATOR_LAT], [180, MERCATOR_LAT], [180, -MERCATOR_LAT], [-180, -MERCATOR_LAT]],
    });
    map.addLayer({ id: 'sonami-wave', type: 'raster', source: 'sonami-wave', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, labels);
    waveSource = map.getSource('sonami-wave') as mapboxgl.CanvasSource;
    const kind = ['get', 'kind'];
    map.addSource('sonami-faults', { type: 'geojson', data: { type: 'FeatureCollection', features: faultFeatures(faults) } });
    map.addLayer({ id: 'sonami-faults', type: 'line', source: 'sonami-faults', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
      'line-color': ['match', kind, 'subduction', '#ed4e22', 'convergent', '#ff8a5c', 'transform', '#c9d2e3', '#6fa8ff'],
      'line-opacity': ['match', kind, 'subduction', 0.85, 'convergent', 0.6, 0.55],
      'line-width': ['interpolate', ['linear'], ['zoom'], 1, ['match', kind, 'subduction', 1.6, 1], 5, ['match', kind, 'subduction', 3, 1.8]] } }, labels);
    map.addSource('sonami-rupture', { type: 'geojson', data: emptyCollection() });
    map.addLayer({ id: 'sonami-rupture-line', type: 'line', source: 'sonami-rupture', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#ed4e22', 'line-width': 1.5, 'line-dasharray': [2, 1.5] } });
    map.addLayer({ id: 'sonami-rupture-glow', type: 'line', source: 'sonami-rupture', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ff6a3d', 'line-width': 14, 'line-opacity': 0.3, 'line-blur': 6 } });
    map.addLayer({ id: 'sonami-rupture-trace', type: 'line', source: 'sonami-rupture', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff1e8', 'line-width': 3 } });
    map.addLayer({ id: 'sonami-epicentre', type: 'circle', source: 'sonami-rupture', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#ed4e22', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    map.addSource('sonami-places', { type: 'geojson', data: emptyCollection() });
    map.addLayer({ id: 'sonami-place-halo', type: 'circle', source: 'sonami-places', filter: ['get', 'fresh'], paint: {
      'circle-radius': 14, 'circle-color': 'rgba(255, 180, 107, 0.25)', 'circle-stroke-color': '#ffb46b', 'circle-stroke-width': 1 } });
    map.addLayer({ id: 'sonami-places', type: 'circle', source: 'sonami-places', paint: {
      'circle-radius': ['case', ['get', 'reached'], 4, 2.5], 'circle-color': ['case', ['get', 'reached'], '#ffb46b', '#8d97a8'],
      'circle-stroke-color': '#05070d', 'circle-stroke-width': 1, 'circle-opacity': ['case', ['get', 'reached'], 1, 0.6] } });
    map.addLayer({ id: 'sonami-place-labels', type: 'symbol', source: 'sonami-places', filter: ['get', 'reached'], layout: {
      'text-field': ['format', ['get', 'name'], { 'font-scale': 1 }, '\n', {}, ['get', 'time'], { 'font-scale': 1.08, 'text-font': ['literal', ['DIN Pro Bold', 'Arial Unicode MS Bold']] }],
      'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-size': 11, 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [0.8, 0],
      'symbol-sort-key': ['get', 'order'] },
      paint: { 'text-color': ['case', ['get', 'fresh'], '#ffffff', '#ffd2a6'], 'text-halo-color': '#05070d', 'text-halo-width': 1.4 } });
    renderRupture(); renderPlaces(); refreshWave();
  });
  map.on('error', e => console.warn('Mapbox:', e.error?.message));
  bindHold(map.getCanvasContainer(),
    (x, y) => { const p = map!.unproject([x, y]); return { lat: p.lat, lon: p.lng }; },
    (lon, lat) => { const p = map!.project([lon, lat]); return { x: p.x, y: p.y }; },
    lat => REACH_PX * (40075 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map!.getZoom()));
  return true;
}

function renderRupture() {
  if (!map) { flatRedraw(); return; }
  const source = map.getSource('sonami-rupture') as mapboxgl.GeoJSONSource | undefined;
  if (!source) return;
  const line = (coordinates: [number, number][]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates } });
  if (holdTrace) { source.setData({ type: 'FeatureCollection', features: [line(holdTrace)] }); return; }
  source.setData(event ? { type: 'FeatureCollection', features: [
    // A fault rupture shows the stretch that broke; a historical source, its published planes.
    ...(event.trace ? [line(event.trace)] : event.segments.map(s => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [ruptureOutline(s)] } }))),
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: event.epicentre } },
  ] } : emptyCollection());
}

function renderPlaces() {
  if (!map) { flatRedraw(); return; }
  const source = map.getSource('sonami-places') as mapboxgl.GeoJSONSource | undefined;
  if (!source) return;
  const now = performance.now();
  source.setData({ type: 'FeatureCollection', features: PLACES.map((place, k) => ({
    type: 'Feature' as const,
    properties: { name: place.name, reached: reached[k] >= 0, fresh: freshUntil[k] > now, order: reached[k] >= 0 ? reached[k] : 1e9,
      time: reached[k] > 0 ? duration(reached[k]) : reached[k] === 0 ? t('atSource') : '' },
    geometry: { type: 'Point' as const, coordinates: [place.lon, place.lat] },
  })) });
}

function flyTo(lon: number, lat: number) {
  if (!map) return;
  const options = { center: [lon, lat] as [number, number], zoom: restingZoom() };
  if (reducedMotion()) map.jumpTo(options); else map.flyTo({ ...options, duration: 1600, essential: true });
}

// Without a Mapbox token the model's own Web Mercator canvas is shown, flat, over land and ocean from the grid.
let flat: HTMLCanvasElement | null = null;
let flatBase: HTMLCanvasElement | null = null;
function initFlat() {
  flat = document.createElement('canvas');
  flat.className = 'flat-map';
  flat.width = flat.height = 1024;
  flatBase = document.createElement('canvas');
  flatBase.width = flatBase.height = 1024;
  const ctx = flatBase.getContext('2d')!, image = ctx.createImageData(1024, 1024);
  for (let y = 0; y < 1024; y++) {
    const row = rowOf(Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 1024))) / RAD);
    for (let x = 0; x < 1024; x++) {
      const d = row >= 0 && row < ROWS ? depth[row * COLS + colOf(-180 + (360 * (x + 0.5)) / 1024)] : 0;
      const s = Math.min(1, d / 6000), k = (y * 1024 + x) * 4;
      image.data.set(d > 0 ? [14 - 6 * s, 24 - 10 * s, 44 - 14 * s, 255] : [38, 42, 50, 255], k);
    }
  }
  ctx.putImageData(image, 0, 0);
  const colors: Record<string, string> = { subduction: 'rgba(237, 78, 34, 0.85)', convergent: 'rgba(255, 138, 92, 0.6)', transform: 'rgba(201, 210, 227, 0.45)', ridge: 'rgba(111, 168, 255, 0.45)' };
  for (const f of faults) { ctx.strokeStyle = colors[f.kind]; ctx.lineWidth = f.kind === 'subduction' ? 1.6 : 1; flatPath(ctx, f.points); ctx.stroke(); }
  $('#map').append(flat);
  $('#map-note').hidden = false;
  const frame = () => { const box = flat!.getBoundingClientRect(), side = Math.min(box.width, box.height); return { box, side, left: (box.width - side) / 2, top: (box.height - side) / 2 }; };
  bindHold(flat, (x, y) => {
    const { side, left, top } = frame(), u = (x - left) / side, v = (y - top) / side;
    return u < 0 || u > 1 || v < 0 || v > 1 ? null : { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / RAD, lon: -180 + 360 * u };
  }, (lon, lat) => {
    const { side, left, top } = frame(), [u, v] = mercator(lon, lat);
    return { x: left + u * side, y: top + v * side };
  }, () => (REACH_PX * 40075) / Math.min(flat!.clientWidth, flat!.clientHeight));
  flatRedraw();
}
/** Web Mercator position of a place as fractions of the flat map. */
const mercator = (lon: number, lat: number): [number, number] =>
  [(lon + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * RAD) / 2)) / Math.PI) / 2];
function flatPath(ctx: CanvasRenderingContext2D, points: [number, number][]) {
  const size = ctx.canvas.width;
  ctx.beginPath();
  const wrap = (lon: number) => ((lon + 540) % 360) - 180;
  points.forEach(([lon, lat], k) => {
    const [u, v] = mercator(wrap(lon), lat);
    const jump = k > 0 && Math.abs(wrap(lon) - wrap(points[k - 1][0])) > 180;
    if (k === 0 || jump) ctx.moveTo(u * size, v * size); else ctx.lineTo(u * size, v * size);
  });
}
function flatRedraw() {
  if (!flat || !sim) return;
  const ctx = flat.getContext('2d')!;
  if (flatBase) ctx.drawImage(flatBase, 0, 0);
  ctx.drawImage(sim.canvas, 0, 0, flat.width, flat.height);
  const dot = (lon: number, lat: number, color: string, radius: number) => {
    const [u, v] = mercator(lon, lat);
    ctx.beginPath(); ctx.arc(u * flat!.width, v * flat!.height, radius, 0, 2 * Math.PI); ctx.fillStyle = color; ctx.fill();
  };
  const trace = holdTrace ?? event?.trace;
  if (trace) { ctx.strokeStyle = '#fff1e8'; ctx.lineWidth = 3; flatPath(ctx, trace); ctx.stroke(); }
  PLACES.forEach((p, k) => dot(p.lon, p.lat, reached?.[k] >= 0 ? '#ffb46b' : '#8d97a8', reached?.[k] >= 0 ? 3 : 2));
  if (event) dot(event.epicentre[0], event.epicentre[1], '#ed4e22', 4);
}

// ---------- press and hold ----------

function bindHold(
  target: HTMLElement,
  locate: (x: number, y: number) => { lat: number; lon: number } | null,
  project: (lon: number, lat: number) => { x: number; y: number },
  reachKm: (lat: number) => number,
) {
  const charge = $('#charge'), label = $('#charge-label'), detail = $('#charge-detail');
  let hold: { id: number; x: number; y: number; started: number; snap: Snap | null; range: [number, number] } | null = null;
  let current: Rupture | null = null;
  let raf = 0;
  const magnitude = () => {
    const [low, high] = hold!.range, share = Math.min(1, (performance.now() - hold!.started) / HOLD_MS);
    return Math.round((low + (high - low) * (1 - (1 - share) ** 2)) * 10) / 10;
  };
  const draw = () => {
    if (!hold?.snap) return;
    const mw = magnitude(), [low, high] = hold.range;
    if (!current || current.mw !== mw) {
      current = rupture(hold.snap.fault, hold.snap.along, mw);
      holdTrace = current.trace;
      renderRupture();
    }
    const box = target.getBoundingClientRect(), at = project(hold.snap.lon, hold.snap.lat);
    charge.style.left = `${box.left + at.x}px`;
    charge.style.top = `${box.top + at.y}px`;
    charge.style.setProperty('--size', `${24 + ((mw - low) / Math.max(0.1, high - low)) * 120}px`);
    label.textContent = `Mw ${mw.toFixed(1)}`;
    detail.textContent = `${t(hold.snap.fault.kind)} · ${Math.round(current.to - current.from)} km`;
    raf = requestAnimationFrame(draw);
  };
  const cancel = () => {
    hold = null; current = null;
    cancelAnimationFrame(raf);
    charge.hidden = true;
    if (holdTrace) { holdTrace = null; renderRupture(); }
  };
  target.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || !depth || !sim || !faults.length) return;
    const box = target.getBoundingClientRect();
    const at = locate(e.clientX - box.left, e.clientY - box.top);
    if (!at) return;
    const snap = nearestFault(faults, at.lat, at.lon, Math.min(600, Math.max(30, reachKm(at.lat))));
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, started: performance.now(), snap, range: snap ? magnitudeRange(snap.fault) : [0, 0] };
    if (!snap) return;
    charge.hidden = false;
    draw();
  });
  target.addEventListener('pointermove', e => {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > MOVE_TOLERANCE) cancel();
  });
  addEventListener('pointerup', e => {
    if (!hold || e.pointerId !== hold.id) return;
    const snap = hold.snap, broken = snap ? current ?? rupture(snap.fault, snap.along, magnitude()) : null;
    cancel();
    if (!snap || !broken) { announce(t('noFault')); return; }
    const pair = platesAt(snap.fault, snap.along), kind = snap.fault.kind;
    startEvent({
      id: 'custom', date: '', magnitude: broken.mw, epicentre: [snap.lon, snap.lat], segments: broken.segments, trace: broken.trace,
      name: { en: plateLabel(pair, 'en'), es: plateLabel(pair, 'es') },
      place: { en: STRINGS.en[kind], es: STRINGS.es[kind] },
    });
  });
  addEventListener('pointercancel', cancel);
  target.addEventListener('contextmenu', e => e.preventDefault());
}

// ---------- interface ----------

let announceTimer = 0;
function announce(message: string, ms = 3500) {
  $('#status').textContent = message;
  clearTimeout(announceTimer);
  if (message) announceTimer = window.setTimeout(() => { $('#status').textContent = ''; }, ms);
}

function updateClock() {
  const minutes = Math.round((sim?.time ?? 0) / 60);
  $('#clock').textContent = `+${String(Math.floor(minutes / 60)).padStart(2, '0')} h ${String(minutes % 60).padStart(2, '0')} min`;
  $('#bar').style.setProperty('--share', String(Math.min(1, (sim?.time ?? 0) / HORIZON)));
}

function updateBar() {
  const bar = $('#bar');
  bar.hidden = !event;
  bar.dataset.phase = phase;
  if (!event) return;
  $('#event-name').textContent = event.name[lang];
  $('#event-magnitude').textContent = event.id === 'custom' ? `${event.place[lang]} · Mw ${event.magnitude.toFixed(1)}` : `Mw ${event.magnitude.toFixed(1)}`;
  const button = $<HTMLButtonElement>('#toggle');
  button.textContent = phase === 'running' ? t('pause') : phase === 'paused' ? t('resume') : t('replay');
  $('#peak').hidden = phase !== 'done';
  updateClock();
}

function renderHistory() {
  $('#history-list').replaceChildren(...EVENTS.map(e => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<span></span><span class="mono"></span>';
    button.children[0].textContent = e.name[lang];
    button.children[1].textContent = `Mw ${e.magnitude.toFixed(1)}`;
    button.addEventListener('click', () => {
      ($('#history') as HTMLDetailsElement).open = false;
      startEvent(e);
      flyTo(e.epicentre[0], e.epicentre[1]);
    });
    item.append(button);
    return item;
  }));
}

function applyLanguage() {
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) node.textContent = t(node.dataset.i18n as StringKey);
  for (const node of document.querySelectorAll<HTMLElement>('[data-lang]')) node.hidden = node.dataset.lang !== lang;
  $('#language').textContent = t('language');
  $('#map-note').textContent = t('noToken');
  map?.setLanguage?.(lang);
  renderHistory();
  updateBar();
  if (reached) renderPlaces();
}

function bindControls() {
  $('#toggle').addEventListener('click', () => {
    if (phase === 'running') { phase = 'paused'; refreshWave(); }
    else if (phase === 'paused') phase = 'running';
    else if (phase === 'done' && event) { startEvent(event); return; }
    updateBar();
  });
  $('#language').addEventListener('click', () => { lang = lang === 'en' ? 'es' : 'en'; applyLanguage(); });
  const about = $<HTMLDialogElement>('#about');
  $('#about-open').addEventListener('click', () => about.showModal());
  $('#about-close').addEventListener('click', () => about.close());
  about.addEventListener('click', e => { if (e.target === about) about.close(); });
  addEventListener('keydown', e => {
    if (e.key === ' ' && event && !(e.target instanceof HTMLButtonElement) && !about.open) { e.preventDefault(); $('#toggle').click(); }
  });
}

// ---------- start ----------

async function main() {
  renderValidation();
  applyLanguage();
  bindControls();
  try { [depth, faults] = await Promise.all([loadDepth(), loadFaults()]); } catch { $('#map-note').textContent = t('loadFailed'); $('#map-note').hidden = false; return; }
  try { sim = new GpuTsunami(depth, stableTimeStep(depth), matchMedia('(max-width: 720px)').matches ? 1024 : 2048); }
  catch { $('#map-note').textContent = t('noGpu'); $('#map-note').hidden = false; return; }
  placeCells = PLACES.map(p => nearestWetCell(depth, p.lat, p.lon));
  sim.setProbes(placeCells);
  reached = new Float32Array(PLACES.length).fill(-1);
  freshUntil = new Float64Array(PLACES.length);
  if (!initMap(import.meta.env.PUBLIC_MAPBOX_TOKEN ?? '')) initFlat();
  const start = EVENTS.find(e => e.id === new URLSearchParams(location.search).get('event'));
  if (start) startEvent(start);
  requestAnimationFrame(frame);
  // A light hook for checking the model from the browser console.
  Object.assign(window, { sonami: { get time() { return sim.time; }, get phase() { return phase; }, project: (lon: number, lat: number) => map?.project([lon, lat]), arrivals: () => PLACES.map((p, k) => ({ name: p.name, arrival: reached[k] })).filter(p => p.arrival >= 0) } });
}

main();
