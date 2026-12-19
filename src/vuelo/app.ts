import * as THREE from 'three';
import { FlightScene, toScene, type TrackLine } from './scene.ts';
import { Planet, groundOf } from './planet.ts';
import { drawChart, type ChartSpec, type Mark } from './charts.ts';
import { STRINGS, STAGE_NAMES, fill, type Lang, type Phase, type StringKey } from './i18n.ts';
import type { FlightData, TrackPoint } from './worker.ts';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
// Afuera's two sections share the language chosen in either.
const saved = (() => { try { return localStorage.getItem('afuera-lang'); } catch { return null; } })();
let lang: Lang = saved === 'es' || saved === 'en' ? saved : navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en';
const t = (k: StringKey) => STRINGS[lang][k];

const TRACK_ORDER = ['ascent', 'orbit', 'coast', 'entry'];
const COLORS: Record<string, string> = { ascent: '#ff7a3d', orbit: '#ffffff', coast: '#7fd1ff', entry: '#ff4d4d' };
const PLAY_SECONDS = 20; // each phase plays in about this long

// Flight reference values (Artemis I): see scripts/vuelo/SIM-SPEC.md.
const REAL = {
  srbsep: 132, meco: 483, insSpeed: 7796.74, apogee: 1_806_000, perigee: 29_600, peakG: 3.25,
  prmStart: 3082, prmEnd: 3104, tliStart: 5367, tliEnd: 6447, tliSpeed: 36_484 / 3.6,
  flybyUtc: Date.UTC(2022, 10, 21, 12, 57), flybyAlt: 130_000,
  drogue: 949, splash: 1202, temp: 2760, drogueSpeed: 145, splashSpeed: 7.6,
};

let data: FlightData | null = null;
let phase: Phase = 'ascent';
let time = 0;
let playing = false;
let last = 0;
const scene = new FlightScene($<HTMLCanvasElement>('#scene'));
// Near the Earth the planet is Bateleur's globe engine (MapLibre); out to the Moon it is the three.js scene.
const planet = new Planet($('#planet'));
const onPlanet = (p: Phase) => p === 'ascent' || p === 'orbit' || p === 'entry';
const tracks = new Map<string, TrackPoint[]>();

// ---------- formatting ----------

const nf = (v: number, d = 0) => v.toLocaleString(lang === 'es' ? 'es-CL' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const km = (m: number, d = 0) => `${nf(m / 1000, d)} km`;
const clock = (s: number) => {
  const sign = s < 0 ? '−' : '';
  s = Math.abs(Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${sign}${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${sign}${m}:${String(x).padStart(2, '0')}`;
};
const utc = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
const utcShort = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const days = (s: number) => `${nf(s / 86400, 2)} ${t('days')}`;

// ---------- data access ----------

function range(p: Phase): [number, number] {
  const tr = tracks.get(p);
  return tr && tr.length ? [tr[0].t, tr[tr.length - 1].t] : [0, 1];
}

function at(p: Phase, s: number): TrackPoint {
  const tr = tracks.get(p)!;
  let lo = 0, hi = tr.length - 1;
  if (s <= tr[0].t) return tr[0];
  if (s >= tr[hi].t) return tr[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tr[mid].t <= s) lo = mid;
    else hi = mid;
  }
  const a = tr[lo], b = tr[hi];
  const k = (s - a.t) / (b.t - a.t);
  const mix = (u?: number, v?: number) => (u === undefined || v === undefined ? undefined : u + (v - u) * k);
  return { t: s, p: a.p, alt: mix(a.alt, b.alt)!, speed: mix(a.speed, b.speed)!, a: mix(a.a, b.a), q: mix(a.q, b.q), mass: mix(a.mass, b.mass), temp: mix(a.temp, b.temp), moon: mix(a.moon, b.moon), moonSpeed: mix(a.moonSpeed, b.moonSpeed), apogee: mix(a.apogee, b.apogee), perigee: mix(a.perigee, b.perigee) };
}

const epochOf = (p: Phase) => (p === 'entry' ? data!.entryEpoch : data!.liftoff);

// ---------- left panel ----------

/**
 * A row of the "simulation vs Artemis I" table. Only 'check' rows test the model: the simulation predicts them. The
 * others come from the flight: a 'target' the solvers aim at, an 'input' set from the timeline, or a 'fit' (a value
 * chosen so the model matches). They are listed apart so they do not pass for evidence.
 */
type Kind = 'check' | 'target' | 'input' | 'fit';
interface Row {
  label: string;
  sim: string;
  real: string;
  kind: Kind;
}

function rows(): Row[] {
  const n = data!.numbers, e = data!.events;
  const np = t('notPublished');
  const r = (label: string, sim: string, real: string, kind: Kind): Row => ({ label, sim, real, kind });
  switch (phase) {
    case 'ascent':
      return [
        r(t('rowMeco'), `T+${clock(n.mecoT)}`, `T+${clock(REAL.meco)}`, 'check'),
        r(t('rowInsSpeed'), `${nf(n.mecoSpeed)} m/s`, `${nf(REAL.insSpeed)} m/s`, 'check'),
        r(t('rowMaxQ'), `${nf(n.maxQ / 1000, 1)} kPa · T+${clock(n.maxQT)}`, np, 'check'),
        r(t('rowOrbit'), `${km(n.apogee)} × ${km(n.perigee, 1)}`, `${km(REAL.apogee)} × ${km(REAL.perigee, 1)}`, 'target'),
        r(t('rowSrb'), `T+${clock(e.srbsep)}`, `T+${clock(REAL.srbsep)}`, 'input'),
        r(t('rowPeakG'), `${nf(n.peakG, 2)} g`, `~${nf(REAL.peakG, 2)} g`, 'fit'),
      ];
    case 'orbit':
      return [
        r(t('rowPrm'), `${nf(n.prmDur, 1)} s`, '22 s', 'check'),
        r(t('rowTli'), `${nf(n.tliDur / 60, 1)} ${t('min')}`, `18–20 ${t('min')}`, 'check'),
        r(t('rowTliSpeed'), `${nf(n.tliSpeed * 3.6)} km/h`, `${nf(REAL.tliSpeed * 3.6)} km/h`, 'check'),
        r(t('perigee'), km(n.prmPerigee), '~185 km', 'target'),
        r(t('rowInjectionShift'), utcShort(data!.liftoff + e.tliStart * 1000), utcShort(data!.liftoff + REAL.tliStart * 1000), 'fit'),
      ];
    case 'coast': {
      const atFlyby = at('coast', e.flyby);
      return [
        r(t('rowFlybySpeed'), `${nf((atFlyby.moonSpeed ?? NaN) / 1000, 2)} km/s`, np, 'check'),
        r(t('rowIcpsLeft'), `${nf(n.icpsLeft)} kg`, t('someLeft'), 'check'),
        r(t('rowFlyby'), `${km(n.flybyAlt)} · ${utc(data!.liftoff + n.flybyT * 1000).slice(5, 16)}`, '~130 km · 11-21 12:57', 'target'),
        r(t('rowInjectionShift'), t('shiftNote'), '', 'fit'),
      ];
    }
    case 'entry':
      return [
        r(t('rowSkip'), `${km(n.skipDipAlt, 1)} → ${km(n.skipApexAlt, 1)}`, 'skip entry', 'check'),
        r(t('rowEntryG'), `${nf(n.entryPeakG, 2)} g`, np, 'check'),
        r(t('rowTemp'), `${nf(n.entryPeakTemp)} °C`, `~${nf(REAL.temp)} °C`, 'check'),
        r(t('rowDrogue'), `${nf(data!.events.drogue ? at('entry', data!.events.drogue).speed : n.drogueSpeed)} m/s`, `~${REAL.drogueSpeed} m/s`, 'check'),
        r(t('rowSplashSpeed'), `${nf(n.splashSpeed, 1)} m/s`, `${nf(REAL.splashSpeed, 1)} m/s`, 'check'),
        r(t('rowDrogueTime'), utcShort(data!.entryEpoch + e.drogue * 1000), '17:36', 'target'),
        r(t('rowSplashTime'), utcShort(data!.entryEpoch + n.splashT * 1000), '17:40:13', 'fit'),
      ];
    default:
      return [];
  }
}

const KIND_LABEL: Record<Exclude<Kind, 'check'>, StringKey> = { target: 'kindTarget', input: 'kindInput', fit: 'kindFit' };

function renderTable() {
  const all = rows();
  const tr = (x: Row) =>
    `<tr class="${x.kind}"><th scope="row">${x.label}${x.kind !== 'check' ? ` <span class="kind">${t(KIND_LABEL[x.kind])}</span>` : ''}</th><td class="mono">${x.sim}</td><td class="mono real">${x.real}</td></tr>`;
  const checks = all.filter((x) => x.kind === 'check');
  const set = all.filter((x) => x.kind !== 'check');
  $('#compare').innerHTML =
    `<caption class="eyebrow">${t('simVsReal')}</caption><thead><tr><td></td><th class="eyebrow">${t('colSim')}</th><th class="eyebrow">${t('colReal')}</th></tr></thead>` +
    `<tbody><tr class="group"><td colspan="3" class="eyebrow">${t('groupChecks')}</td></tr>${checks.map(tr).join('')}</tbody>` +
    (set.length ? `<tbody class="set"><tr class="group"><td colspan="3" class="eyebrow">${t('groupSet')}</td></tr>${set.map(tr).join('')}</tbody>` : '');
}

// ---------- the lab ----------

// The presets and limits mirror lab.ts (kept here so the page does not load the flight code on the main thread).
interface Design {
  isp: number;
  thrust: number;
  engineMass: number;
  prop: number;
  hydrogenOnly: boolean;
}
const PRESETS: Record<'icps' | 'snre' | 'nerva', Design> = {
  icps: { isp: 465.5, thrust: 110_000, engineMass: 300, prop: 29_000, hydrogenOnly: false },
  snre: { isp: 875, thrust: 73_000, engineMass: 2_500, prop: 17_000, hydrogenOnly: true },
  nerva: { isp: 825, thrust: 333_600, engineMass: 10_430, prop: 17_000, hydrogenOnly: true },
};
const MAX_PROP = { hydrolox: 29_000, hydrogen: 17_000 };
let design: Design = { ...PRESETS.icps };
let labRequest = 0;
let labTimer = 0;
let labResult: { payload: number; tli: number; tw: number; dry: number } | null = null;

function renderLab() {
  const maxProp = design.hydrogenOnly ? MAX_PROP.hydrogen : MAX_PROP.hydrolox;
  const slider = (key: keyof Design, label: StringKey, min: number, max: number, step: number, value: number, shown: string) =>
    `<label class="knob"><span class="eyebrow">${t(label)}</span><input type="range" data-knob="${key}" min="${min}" max="${max}" step="${step}" value="${value}" /><span class="mono knob-value" data-value="${key}">${shown}</span></label>`;
  $('#lab').innerHTML = `
    <h3 class="eyebrow">${t('labDesign')}</h3>
    <div class="lab-row"><span class="eyebrow">${t('labPresets')}</span>
      <div class="seg">${(['icps', 'snre', 'nerva'] as const).map((k) => `<button type="button" data-preset="${k}">${STAGE_NAMES[k][lang].replace(/\s*\(.*\)$/, '').replace(/, (as flown|la que voló)$/, '')}</button>`).join('')}</div>
    </div>
    <div class="lab-row"><span class="eyebrow">${t('labPropellant')}</span>
      <div class="seg"><button type="button" data-fuel="hydrolox" aria-pressed="${!design.hydrogenOnly}">${t('labHydrolox')}</button><button type="button" data-fuel="hydrogen" aria-pressed="${design.hydrogenOnly}">${t('labHydrogen')}</button></div>
    </div>
    ${slider('isp', 'labIsp', 250, 1000, 5, design.isp, `${nf(design.isp)} s`)}
    ${slider('thrust', 'labThrust', 20_000, 500_000, 1_000, design.thrust, `${nf(design.thrust / 1000)} kN`)}
    ${slider('engineMass', 'labEngineMass', 100, 15_000, 50, design.engineMass, `${nf(design.engineMass / 1000, 2)} t`)}
    ${slider('prop', 'labProp', 1_000, maxProp, 500, Math.min(design.prop, maxProp), `${nf(Math.min(design.prop, maxProp) / 1000, 1)} t`)}
    <div id="lab-result" class="lab-result" aria-live="polite"></div>
    <p class="lab-how">${t('labHow')}</p>
    <h3 class="eyebrow liftoff-title">${t('labLiftoff')}</h3><p class="liftoff">${fill(t('labLiftoffText'), { tw: nf(data!.tw.withBoosters, 2), core: nf(data!.tw.coreOnly, 2), rs25: nf(data!.tw.rs25) })}</p>`;
  renderLabResult();
}

function renderLabResult() {
  const box = document.querySelector<HTMLElement>('#lab-result');
  if (!box || !data) return;
  if (!labResult) {
    box.innerHTML = `<p class="mono">${t('labComputing')}</p>`;
    return;
  }
  const icps = data.lab.find((x) => x.key === 'icps')!.payload;
  const reach = labResult.payload > 0;
  const diff = reach ? `${labResult.payload >= icps ? '+' : '−'}${nf((Math.abs(labResult.payload - icps) / icps) * 100)} %` : '';
  const width = Math.min(100, (100 * labResult.payload) / (icps * 1.6));
  box.innerHTML = `
    <p class="result-main">${reach ? `${t('labPayload')}: <b class="mono">${nf(labResult.payload / 1000, 1)} t</b> <span class="mono muted">${fill(t('labVsIcps'), { d: diff })}</span>` : `<b>${t('labNoReach')}</b>`}</p>
    <div class="bar-track"><span class="fill" style="width:${width}%"></span><span class="mark" style="left:${(100 * icps) / (icps * 1.6)}%" title="ICPS"></span></div>
    <p class="mono stage-nums"><span>${t('labBurn')}: ${reach ? `${nf(labResult.tli / 60, 1)} ${t('min')}` : '—'}</span><span>${t('labEmpty')}: ${nf(labResult.dry / 1000, 1)} t</span><span>${t('labTw')}: ${nf(labResult.tw, 1)}</span></p>`;
}

function askLab() {
  clearTimeout(labTimer);
  labResult = null;
  renderLabResult();
  labTimer = window.setTimeout(() => worker.postMessage({ type: 'lab', id: ++labRequest, design }), 220);
}

function onLabInput(ev: Event) {
  const el = ev.target as HTMLElement;
  if (el instanceof HTMLInputElement && el.dataset.knob) {
    const key = el.dataset.knob as keyof Design;
    (design as unknown as Record<string, number>)[key] = Number(el.value);
    const v = Number(el.value);
    const shown = key === 'isp' ? `${nf(v)} s` : key === 'thrust' ? `${nf(v / 1000)} kN` : key === 'engineMass' ? `${nf(v / 1000, 2)} t` : `${nf(v / 1000, 1)} t`;
    document.querySelector(`[data-value="${key}"]`)!.textContent = shown;
    askLab();
  }
}

function onLabClick(ev: Event) {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!b) return;
  if (b.dataset.preset) design = { ...PRESETS[b.dataset.preset as keyof typeof PRESETS] };
  else if (b.dataset.fuel) {
    design.hydrogenOnly = b.dataset.fuel === 'hydrogen';
    design.prop = Math.min(design.prop, design.hydrogenOnly ? MAX_PROP.hydrogen : MAX_PROP.hydrolox);
  } else return;
  renderLab();
  askLab();
}

function renderPanel() {
  const lead: Record<Phase, StringKey> = { ascent: 'leadAscent', orbit: 'leadOrbit', coast: 'leadCoast', entry: 'leadEntry', lab: 'leadLab' };
  $('#lead').textContent = t(lead[phase]);
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-phase]')) b.setAttribute('aria-pressed', String(b.dataset.phase === phase));
  const table = $('#compare');
  const lab = $('#lab');
  if (!data) {
    table.hidden = true;
    lab.hidden = true;
    return;
  }
  table.hidden = phase === 'lab';
  lab.hidden = phase !== 'lab';
  if (phase !== 'lab') renderTable();
  else renderLab();
}

// ---------- charts ----------

function charts(): ChartSpec[] {
  if (!data || phase === 'lab') return [];
  const tr = tracks.get(phase)!;
  const x = tr.map((p) => p.t);
  const e = data.events;
  const real = (v: number, label: string): Mark => ({ x: v, label: `${label} · ${t('realMark')}`, real: true });
  switch (phase) {
    case 'ascent': {
      const marks: Mark[] = [{ x: e.srbsep, label: 'SRB' }, real(REAL.srbsep, 'SRB'), { x: data.numbers.mecoT, label: 'MECO' }, real(REAL.meco, 'MECO'), { x: e.maxq, label: 'max-Q' }];
      const xf = (v: number) => `T+${clock(v)}`;
      return [
        { title: t('chartAlt'), series: [{ x, y: tr.map((p) => p.alt / 1000), color: COLORS.ascent }], marks, xFormat: xf },
        {
          title: t('chartGQ'),
          series: [
            { x, y: tr.map((p) => p.a ?? 0), color: '#ffb46b', label: 'g' },
            { x, y: tr.map((p) => (p.q ?? 0) / 1000), color: '#7fd1ff', label: 'kPa', right: true },
          ],
          marks,
          xFormat: xf,
        },
      ];
    }
    case 'orbit': {
      const marks: Mark[] = [{ x: e.prmStart, label: 'PRM' }, real(REAL.prmStart, 'PRM'), { x: e.tliStart, label: 'TLI' }, real(REAL.tliStart, 'TLI'), real(REAL.tliEnd, 'TLI end')];
      const xf = (v: number) => `T+${clock(v)}`;
      return [
        { title: t('chartAlt'), series: [{ x, y: tr.map((p) => p.alt / 1000), color: '#ffffff' }], marks, xFormat: xf },
        { title: t('chartSpeed'), series: [{ x, y: tr.map((p) => p.speed / 1000), color: '#7fd1ff' }], marks, xFormat: xf },
      ];
    }
    case 'coast': {
      const flybyReal = (REAL.flybyUtc - data.liftoff) / 1000;
      const marks: Mark[] = [{ x: e.flyby, label: 'flyby' }, real(flybyReal, 'flyby')];
      const xf = (v: number) => fill(t('dayN'), { n: nf(v / 86400, 1) });
      return [
        {
          title: t('chartDist'),
          series: [
            { x, y: tr.map((p) => (p.alt + 6_371_000) / 1e6), color: '#7fd1ff', label: t('chartEarth') },
            { x, y: tr.map((p) => (p.moon ?? NaN) / 1e6), color: '#b9b4aa', label: t('chartMoon') },
          ],
          marks,
          xFormat: xf,
        },
        {
          title: t('chartSpeed'),
          series: [
            { x, y: tr.map((p) => p.speed / 1000), color: '#7fd1ff', label: t('chartEarth') },
            { x, y: tr.map((p) => (p.moonSpeed ?? NaN) / 1000), color: '#b9b4aa', label: t('chartMoon') },
          ],
          marks,
          xFormat: xf,
        },
      ];
    }
    case 'entry': {
      const marks: Mark[] = [{ x: e.drogue, label: 'drogues' }, real(REAL.drogue, 'drogues'), { x: data.numbers.splashT, label: 'splash' }, real(REAL.splash, 'splash')];
      const xf = (v: number) => utcShort(data!.entryEpoch + v * 1000);
      return [
        { title: t('chartAlt'), series: [{ x, y: tr.map((p) => p.alt / 1000), color: COLORS.entry }], marks, xFormat: xf },
        { title: t('chartTemp'), series: [{ x, y: tr.map((p) => (p.temp && p.temp > 0 ? p.temp : 0)), color: '#ffb46b' }], marks, xFormat: xf },
      ];
    }
  }
}

let specs: ChartSpec[] = [];
function renderCharts() {
  specs = charts();
  $('#charts').hidden = !specs.length;
  drawCharts();
}
function drawCharts() {
  const cs = [$<HTMLCanvasElement>('#chart-a'), $<HTMLCanvasElement>('#chart-b')];
  specs.forEach((s, i) => drawChart(cs[i], s, time));
}

// ---------- readouts and playback ----------

function readouts() {
  if (!data || phase === 'lab') return;
  const p = at(phase, time);
  const cells: [string, string][] = [];
  if (phase === 'entry') cells.push(['UTC', utcShort(data.entryEpoch + time * 1000)]);
  else if (phase === 'coast') cells.push([t('tPlus'), days(time)]);
  else cells.push([t('tPlus'), clock(time)]);
  cells.push([t('altitude'), km(p.alt, p.alt < 1e6 ? 1 : 0)]);
  // On the way to the Moon both speeds matter: against the Earth it slows to almost nothing, against the Moon it rises.
  if (phase === 'coast') cells.push([t('speedEarth'), `${nf(p.speed / 1000, 2)} km/s`], [t('speedMoon'), `${nf((p.moonSpeed ?? NaN) / 1000, 2)} km/s`]);
  else cells.push([t('speed'), `${nf(p.speed / 1000, 2)} km/s`]);
  if (phase === 'ascent') cells.push([t('accel'), `${nf(p.a ?? 0, 2)} g`], [t('mass'), `${nf((p.mass ?? 0) / 1000)} t`]);
  if (phase === 'orbit') cells.push([t('apogee'), km(p.apogee ?? 0)], [t('perigee'), km(p.perigee ?? 0)]);
  if (phase === 'coast') cells.push([t('toMoon'), km(p.moon ?? 0)]);
  if (phase === 'entry') cells.push([t('accel'), `${nf(p.a ?? 0, 2)} g`], [t('temperature'), p.temp !== undefined && Number.isFinite(p.temp) ? `${nf(p.temp)} °C` : '—']);
  $('#readouts').innerHTML = cells.map(([k, v]) => `<div class="stat"><span class="eyebrow">${k}</span><span class="mono big">${v}</span></div>`).join('');
  const [t0, t1] = range(phase);
  $<HTMLInputElement>('#scrub').value = String((time - t0) / (t1 - t0));
}

function setPlaying(on: boolean) {
  playing = on;
  const [, t1] = range(phase);
  $('#play').textContent = on ? t('pause') : time >= t1 ? t('replay') : t('play');
  last = performance.now();
}

function selectPhase(p: Phase) {
  phase = p;
  document.querySelector<HTMLElement>('.page')!.dataset.view = p;
  renderPanel();
  const bar = $('#bar');
  bar.hidden = p === 'lab' || !data;
  if (!data) return;
  if (p === 'lab') {
    time = range('coast')[1];
    scene.setTime(data.liftoff, 'coast', time, TRACK_ORDER);
    frameFor('coast');
    renderCharts();
    return;
  }
  time = range(p)[0];
  frameFor(p);
  renderCharts();
  readouts();
  setPlaying(true);
}

function framePlanet(p: Phase) {
  const tr = tracks.get(p)!;
  const epoch = epochOf(p);
  const first = tr[0], mid = tr[Math.floor(tr.length / 2)];
  if (p === 'ascent') planet.view(groundOf(first.p, epoch, first.t), 4.6, 60, data!.numbers.azimuth - 90, true);
  // In orbit the globe turns to keep the stage under the camera, so the path just flown stays on the near side.
  else if (p === 'orbit') planet.view(groundOf(first.p, epoch, first.t), 1.7, 35, data!.numbers.azimuth - 90, true);
  else planet.view(groundOf(mid.p, epoch, mid.t), 3.1, 50, -32);
}

function showStage(p: Phase) {
  const near = onPlanet(p);
  $('#planet').hidden = !near;
  $('#scene').hidden = near;
  if (near) planet.resize();
  else scene.resize();
}

function frameFor(p: Phase) {
  showStage(p);
  if (onPlanet(p)) {
    framePlanet(p);
    return;
  }
  // To the Moon (and the lab): Earth and Moon together, seen from above the Moon's orbit.
  const pts = scene.lines.get('coast')!.track.points;
  const moon = pts[pts.length - 1].clone();
  scene.frame(moon.clone().multiplyScalar(0.5), 620, new THREE.Vector3().crossVectors(moon, new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(0.3).add(new THREE.Vector3(0, 1, 0)), false);
}

function tick(now: number) {
  if (data && phase !== 'lab') {
    const [t0, t1] = range(phase);
    if (playing) {
      time = Math.min(t1, time + ((now - last) / 1000) * ((t1 - t0) / PLAY_SECONDS));
      if (time >= t1) setPlaying(false);
    }
    last = now;
    if (onPlanet(phase)) planet.setTime(phase, time);
    else scene.setTime(epochOf(phase), phase, time, TRACK_ORDER);
    readouts();
    drawCharts();
  }
  if (!data || !onPlanet(phase)) scene.render();
  requestAnimationFrame(tick);
}

// ---------- startup ----------

function applyLanguage() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as StringKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-lang]')) el.hidden = el.dataset.lang !== lang;
  $('#language').textContent = t('language');
  $('#scene').setAttribute('aria-label', t('sceneLabel'));
  renderPanel();
  renderCharts();
  if (data) setPlaying(playing);
}

$('#language').addEventListener('click', () => {
  lang = lang === 'en' ? 'es' : 'en';
  try {
    localStorage.setItem('afuera-lang', lang);
  } catch {}
  applyLanguage();
});
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-phase]')) b.addEventListener('click', () => selectPhase(b.dataset.phase as Phase));
$('#play').addEventListener('click', () => {
  if (!data) return;
  const [t0, t1] = range(phase);
  if (!playing && time >= t1) time = t0;
  setPlaying(!playing);
});
// Back to the phase's framing without touching the time (a drag can carry the vehicle off screen).
$('#recenter').addEventListener('click', () => {
  if (data && phase !== 'lab') frameFor(phase);
});
$('#lab').addEventListener('input', onLabInput);
$('#lab').addEventListener('click', onLabClick);
$<HTMLInputElement>('#scrub').addEventListener('input', (e) => {
  if (!data) return;
  const [t0, t1] = range(phase);
  time = t0 + Number((e.target as HTMLInputElement).value) * (t1 - t0);
  setPlaying(false);
});
const about = $<HTMLDialogElement>('#about');
$('#about-open').addEventListener('click', () => about.showModal());
$('#about-close').addEventListener('click', () => about.close());
addEventListener('resize', drawCharts);
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.closest?.('input, dialog[open]')) return;
  if (e.key === ' ') {
    e.preventDefault();
    $('#play').click();
  }
});

applyLanguage();
$('#status').textContent = t('computing');
requestAnimationFrame(tick);

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
worker.onmessage = (ev: MessageEvent<{ ok?: boolean; data?: FlightData; error?: string; type?: string; id?: number; payload?: number; tli?: number; tw?: number; dry?: number }>) => {
  if (ev.data.type === 'lab') {
    if (ev.data.id === labRequest) {
      labResult = { payload: ev.data.payload!, tli: ev.data.tli!, tw: ev.data.tw!, dry: ev.data.dry! };
      renderLabResult();
    }
    return;
  }
  if (!ev.data.ok || !ev.data.data) {
    $('#status').textContent = `${t('failed')} ${ev.data.error ?? ''}`;
    return;
  }
  data = ev.data.data;
  $('#status').textContent = '';
  const add = (key: string, pts: TrackPoint[], epoch: number) => {
    tracks.set(key, pts);
    const line: TrackLine = { key, points: pts.map((p) => toScene(p.p)), times: pts.map((p) => p.t), epoch, color: COLORS[key] };
    scene.addTrack(line);
  };
  add('ascent', data.ascent, data.liftoff);
  add('orbit', data.orbit, data.liftoff);
  add('coast', data.coast, data.liftoff);
  add('entry', data.entry, data.entryEpoch);
  planet.ready.then(() => {
    planet.addTrack('ascent', data!.ascent.map((p) => p.p), data!.ascent.map((p) => p.t), data!.liftoff, COLORS.ascent, false);
    planet.addTrack('orbit', data!.orbit.map((p) => p.p), data!.orbit.map((p) => p.t), data!.liftoff, COLORS.orbit, true);
    planet.addTrack('entry', data!.entry.map((p) => p.p), data!.entry.map((p) => p.t), data!.entryEpoch, COLORS.entry, false);
    document.body.dataset.ready = '';
    selectPhase('ascent');
  });
};
worker.postMessage('run');
