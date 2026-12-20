// Afuera · Artemis: the launch game. Pick a mission, a rocket and a pad on the globe, then fly it live: the physics
// in sim.ts, the picture in view.ts. NASA's Artemis I replay (src/vuelo) is one of the missions and loads on demand.

import { View, type CameraMode, type Frame } from './view.ts';
import { Globe } from './globe.ts';
import { advice, moonAdvice, KICK, MOON_LEAD, MOON_DV, MOON_READY, type Advice, type MoonAdvice } from './advice.ts';
import vueloCss from '../vuelo/vuelo.css?url';
import { Flight, MOON_GOAL, Q_ALPHA_LIMIT, inclinationFor, velocityReference, lunarWindow, padPosition, predict, spinAngle, type Prediction, type Setup, type Site } from './sim.ts';
import { ROCKETS, idealDeltaV, liftoffMass, rocketByKey, thrustOf, type Rocket } from './rockets.ts';
import { STRINGS, fill, type Key, type Lang } from './i18n.ts';
import { DEG, G0, MU_EARTH, P0, R_EARTH } from '../vuelo/consts.ts';
import { altitude, julian, relativeVelocity } from '../vuelo/frames.ts';
import { sunPosition } from '../vuelo/ephem.ts';
import { atmosphere } from '../vuelo/atmosphere.ts';
import { cross, dot, norm, sub, unit, type V3 } from '../vuelo/vec.ts';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

// ---------- language ----------

const saved = (() => { try { return localStorage.getItem('afuera-lang'); } catch { return null; } })();
let lang: Lang = saved === 'es' || saved === 'en' ? saved : navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en';
const t = (k: Key) => STRINGS[lang][k] as string;
const locale = () => (lang === 'es' ? 'es-CL' : 'en-US');
const nf = (v: number, d = 0) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const km = (m: number) => `${nf(m / 1000, Math.abs(m) < 1e6 ? 1 : 0)} km`;
const tons = (kg: number) => `${nf(kg / 1000, kg < 100_000 ? 1 : 0)} t`;
const kms = (ms: number) => `${nf(ms / 1000, 2)} km/s`;
/** A dose in mSv; small ones in µSv. */
const sv = (msv: number) => (msv < 0.1 ? `${nf(msv * 1000, msv < 0.001 ? 2 : 0)} µSv` : `${nf(msv, msv < 10 ? 2 : 1)} mSv`);
const doseRate = (msvh: number) => `${sv(msvh)}/h`;
const speed = (ms: number) => (Math.abs(ms) < 10_000 ? `${nf(ms)} m/s` : kms(ms));
function clock(s: number) {
  s = Math.max(0, Math.floor(s));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const mm = String(m).padStart(2, '0'), xx = String(x).padStart(2, '0');
  if (d) return `${d} ${t('days')} ${String(h).padStart(2, '0')}:${mm}:${xx}`;
  return h ? `${h}:${mm}:${xx}` : `${m}:${xx}`;
}
const when = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hour12: false }) + ' UTC';

// ---------- what you can pick ----------

type MissionKey = 'space' | 'orbit' | 'escape' | 'moon' | 'artemis';
// Δv a real ascent needs, losses to gravity and air included, km/s (a rule of thumb, shown as "about").
const MISSIONS: { key: MissionKey; need: number }[] = [
  { key: 'space', need: 2.0 },
  { key: 'orbit', need: 9.4 },
  { key: 'escape', need: 12.6 },
  { key: 'moon', need: 12.5 },
  { key: 'artemis', need: 0 },
];
const MISSION_TEXT: Record<MissionKey, [Key, Key]> = {
  space: ['missionSpace', 'missionSpaceGoal'],
  orbit: ['missionOrbit', 'missionOrbitGoal'],
  escape: ['missionEscape', 'missionEscapeGoal'],
  moon: ['missionMoon', 'missionMoonGoal'],
  artemis: ['missionArtemis', 'missionArtemisGoal'],
};

const SITES: (Site & { key: string })[] = [
  { key: 'ksc', lat: 28.6082, lon: -80.6041 },
  { key: 'kourou', lat: 5.2396, lon: -52.7682 },
  { key: 'baikonur', lat: 45.965, lon: 63.305 },
  { key: 'wenchang', lat: 19.6145, lon: 110.951 },
  { key: 'tanegashima', lat: 30.4009, lon: 130.975 },
  { key: 'sriharikota', lat: 13.7199, lon: 80.2304 },
  { key: 'mahia', lat: -39.2615, lon: 177.8649 },
  { key: 'vandenberg', lat: 34.632, lon: -120.611 },
];

const WARPS = [1, 2, 5, 10, 20, 50, 100, 1000, 10_000, 100_000];

let missionKey: MissionKey = 'orbit';
let rocketKey: Rocket['key'] = 'sls';
const payloads: Record<string, number> = Object.fromEntries(ROCKETS.map((r) => [r.key, r.payload.mass]));
let siteIndex = 0;
let customSite: Site | null = null;
let azimuth = 90;
let epoch = Date.now();
let windowNote = '';
let flyAzimuth = 90;

const site = (): Site => customSite ?? SITES[siteIndex];
const rocket = () => rocketByKey(rocketKey);
const doneSet = (() => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem('afuera-launch-done') ?? '[]'));
  } catch {
    return new Set<string>();
  }
})();

// ---------- the scene ----------

const game = $('#game');
// Near the Earth the scene is Bateleur's globe (map, relief, 3D ground); the Moon view is the three.js scene.
const view = new View($<HTMLCanvasElement>('#g-scene'));
const globe = new Globe($('#g-map'));
let camMode: CameraMode = 'earth';

type State = 'setup' | 'pad' | 'flight';
let state: State = 'setup';
let flight: Flight | null = null;
let pred: Prediction | null = null;
let predClock = 0;
let warpIdx = 0;
let paused = false;
let resultOpen = false;
let keepFlying = false;
let maxAlt = 0;
let eventsSeen = 0;
const keys = new Set<string>();

// ---------- setup panel ----------

function sunUnit(ms: number): V3 {
  return unit(sunPosition(julian(new Date(ms))));
}

/** Next time after `from` when the Sun is at least 10° up at the pad, to the minute. */
function nextDaylight(s: Site, from: number): number {
  for (let k = 0; k < 24 * 6; k++) {
    const ms = from + k * 600_000;
    const up = unit(padPosition(s, ms, 0));
    if (dot(up, sunUnit(ms)) > Math.sin(10 * DEG)) return Math.ceil(ms / 60_000) * 60_000;
  }
  return from;
}

function computeEpoch() {
  windowNote = '';
  flyAzimuth = azimuth;
  // Orbit flies in the Moon's plane too, so that from the orbit the Moon is a burn away.
  if (missionKey === 'moon' || missionKey === 'orbit') {
    const w = lunarWindow(site(), azimuth, Date.now());
    if (w) {
      epoch = w.epoch;
      flyAzimuth = w.azimuth;
      windowNote = Math.abs(w.azimuth - azimuth) > 0.5 ? fill(t('launchMoonAz'), { when: when(epoch), az: nf(w.azimuth) }) : fill(t('launchMoon'), { when: when(epoch) });
    } else {
      epoch = Date.now();
      windowNote = t('noWindow');
    }
  } else {
    epoch = nextDaylight(site(), Date.now());
    windowNote = fill(t('launchNow'), { when: when(epoch) });
  }
}

function liftoffThrust(r: Rocket) {
  let T = 0;
  const s0 = r.stages[0];
  T += thrustOf(s0, 0) - P0 * s0.exitArea;
  if (s0.parallel && r.stages[1]) T += thrustOf(r.stages[1], 0) - P0 * r.stages[1].exitArea;
  return T;
}

function renderSetup() {
  const r = rocket();
  // Missions.
  $('#g-missions').innerHTML = MISSIONS.map((m) => {
    const [name, goal] = MISSION_TEXT[m.key];
    const on = m.key === missionKey;
    const done = doneSet.has(m.key) ? `<span class="g-done">${t('done')}</span>` : '';
    return `<button type="button" role="radio" aria-checked="${on}" data-mission="${m.key}"><span class="g-mname">${t(name)}${done}</span><span class="g-mgoal">${t(goal)}</span></button>`;
  }).join('');
  // Rockets.
  $('#g-rockets').innerHTML = ROCKETS.map((x) => `<button type="button" role="radio" aria-checked="${x.key === rocketKey}" data-rocket="${x.key}">${x.name}</button>`).join('');
  // Payload.
  const p = payloads[r.key];
  const slider = $<HTMLInputElement>('#g-payload');
  slider.value = String((p - r.payload.min) / (r.payload.max - r.payload.min));
  $('#g-payload-out').textContent = tons(p);
  // Sites.
  const names = STRINGS[lang].sites;
  const list = SITES.map((s, i) => `<button type="button" role="radio" aria-checked="${!customSite && i === siteIndex}" data-site="${i}">${names[s.key]}</button>`);
  if (customSite) list.push(`<button type="button" role="radio" aria-checked="true" data-site="custom">${t('custom')} · ${latLon(customSite)}</button>`);
  $('#g-sites').innerHTML = list.join('');
  $<HTMLInputElement>('#g-azimuth').value = String(azimuth);
  $('#g-azimuth-out').textContent = `${nf(azimuth)}°`;
  renderDerived();
}

const latLon = (s: Site) => {
  const ns = lang === 'es' ? (s.lat >= 0 ? 'N' : 'S') : s.lat >= 0 ? 'N' : 'S';
  const ew = lang === 'es' ? (s.lon >= 0 ? 'E' : 'O') : s.lon >= 0 ? 'E' : 'W';
  return `${nf(Math.abs(s.lat), 1)}° ${ns} ${nf(Math.abs(s.lon), 1)}° ${ew}`;
};

function renderDerived() {
  const r = rocket();
  const payload = payloads[r.key];
  const m0 = liftoffMass(r, payload);
  const tw = liftoffThrust(r) / (m0 * G0);
  const dv = idealDeltaV(r, 0, r.stages.map((s) => s.prop), payload, true) / 1000;
  const m = MISSIONS.find((x) => x.key === missionKey)!;
  const lines: string[] = [];
  if (missionKey !== 'artemis') {
    lines.push(`<p>${fill(t('needs'), { need: nf(m.need, 1), have: nf(dv, 1) })}</p>`);
    if (dv < m.need) lines.push(`<p class="g-warn">${fill(t('needsShort'), { gap: nf(m.need - dv, 1) })}</p>`);
    lines.push(`<p>${fill(tw < 1 ? t('twLow') : t('tw'), { tw: nf(tw, 2) })}</p>`);
    lines.push(`<p>${fill(t('incl'), { incl: nf(inclinationFor(site().lat, flyAzimuth), 1) })}</p>`);
    lines.push(`<p>${windowNote}</p>`);
  }
  $('#g-derived').innerHTML = lines.join('');
  const go = $<HTMLButtonElement>('#g-topad');
  go.textContent = missionKey === 'artemis' ? t('missionArtemis') : t('toPad');
}

function setupChanged(recompute = true) {
  if (recompute) computeEpoch();
  renderSetup();
  const s = site();
  globe.lookAt(s.lat, s.lon);
}

$('#g-missions').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mission]');
  if (!b) return;
  missionKey = b.dataset.mission as MissionKey;
  setupChanged();
});
$('#g-rockets').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-rocket]');
  if (!b) return;
  rocketKey = b.dataset.rocket as Rocket['key'];
  setupChanged(false);
});
$('#g-sites').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-site]');
  if (!b || b.dataset.site === 'custom') return;
  siteIndex = Number(b.dataset.site);
  customSite = null;
  setupChanged();
});
// Radio groups move with the arrow keys, as radio buttons do.
for (const id of ['#g-missions', '#g-rockets', '#g-sites']) {
  $(id).addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const items = [...$(id).querySelectorAll<HTMLButtonElement>('button')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const next = items[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
    next.click();
    $(id).querySelectorAll<HTMLButtonElement>('button')[items.indexOf(next)]?.focus();
  });
}
$('#g-payload').addEventListener('input', (e) => {
  const r = rocket();
  const k = Number((e.target as HTMLInputElement).value);
  payloads[r.key] = Math.round((r.payload.min + k * (r.payload.max - r.payload.min)) / 100) * 100;
  $('#g-payload-out').textContent = tons(payloads[r.key]);
  renderDerived();
});
let azTimer = 0;
$('#g-azimuth').addEventListener('input', (e) => {
  azimuth = Number((e.target as HTMLInputElement).value);
  $('#g-azimuth-out').textContent = `${nf(azimuth)}°`;
  flyAzimuth = azimuth;
  renderDerived();
  clearTimeout(azTimer);
  azTimer = window.setTimeout(() => {
    computeEpoch();
    renderDerived();
  }, 250);
});
$('#g-topad').addEventListener('click', () => {
  if (missionKey === 'artemis') {
    location.hash = 'artemis-i';
    return;
  }
  toPad();
});

// Clicking the globe (not dragging it) picks a launch spot there.
globe.onPick = (lat, lon) => {
  if (state !== 'setup') return;
  // Near a listed pad: take the pad.
  const near = SITES.findIndex((p) => Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos(lat * DEG)) < 2.5);
  if (near >= 0) {
    siteIndex = near;
    customSite = null;
  } else customSite = { lat, lon };
  setupChanged();
};

// ---------- flight ----------

function setupOf(): Setup {
  return { rocket: rocket(), payload: payloads[rocketKey], site: site(), azimuth: flyAzimuth, epoch };
}

function toPad() {
  closeParts();
  flight = new Flight(setupOf());
  state = 'pad';
  pred = null;
  warpIdx = 0;
  paused = false;
  resultOpen = false;
  keepFlying = false;
  maxAlt = 0;
  eventsSeen = 0;
  view.rocketVisible = globe.rocketVisible = true;
  view.setRocket(flight.rocket, 0, true);
  globe.setRocket(flight.rocket, 0, true);
  view.clearTrail();
  globe.clearTrail();
  view.setPrediction([], [], null);
  globe.setPrediction([]);
  setCamera('rocket');
  game.dataset.state = 'pad';
  $('#g-setup').hidden = true;
  $('#g-flight').hidden = false;
  $('#g-hud').hidden = false;
  $('#g-controls').hidden = false;
  $('#g-result').hidden = true;
  $('#g-log').innerHTML = '';
  const [name] = MISSION_TEXT[missionKey];
  $('#g-fmission').textContent = `${t('mission')} · ${t(name)}`;
  $<HTMLInputElement>('#g-throttle').value = '1';
  flight.throttle = 1;
  updateControls();
  coachStart();
  if (!coachOn) toast(t('padHint'), 6000);
}

function toSetup() {
  closeParts();
  state = 'setup';
  flight = null;
  pred = null;
  game.dataset.state = 'setup';
  $('#g-setup').hidden = false;
  $('#g-flight').hidden = true;
  $('#g-hud').hidden = true;
  $('#g-controls').hidden = true;
  $('#g-result').hidden = true;
  resultOpen = false;
  view.rocketVisible = globe.rocketVisible = false;
  view.clearTrail();
  globe.clearTrail();
  view.setPrediction([], [], null);
  globe.setPrediction([]);
  setCamera('earth');
  setupChanged();
}

function setCamera(mode: CameraMode) {
  if (state === 'flight' && mode !== camMode) saw('camera');
  camMode = mode;
  view.setMode(mode);
  const far = mode === 'moon';
  if (!far) globe.setMode(state === 'setup' ? 'setup' : mode);
  $('#g-map').hidden = far;
  $('#g-scene').hidden = !far;
  if (!far) globe.resize();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-cam]')) b.setAttribute('aria-pressed', String(b.dataset.cam === mode));
}


// ---------- the guide: each key when the flight needs it ----------
//
// One card at a time on the stage: the key, what it does and why now. A step shows when its moment comes (the
// throttle after liftoff, staging when a stage runs dry) and is done when the player actually uses it; the control
// it talks about is outlined. Finished or closed, it stays off until "Replay the guide".

type Seen = 'ignite' | 'throttle' | 'pitch' | 'prograde' | 'stage' | 'cut' | 'warp' | 'camera' | 'pause';
interface CoachStep {
  id: Seen;
  keys: string[];
  title: Key;
  body: Key;
  target: string;
  /** Its moment has come (and, for urgent steps, it goes before any other). */
  when: (f: Flight) => boolean;
  urgent?: boolean;
}

const lastStage = (f: Flight) => f.rocket.stages.length - 1;
const COACH: CoachStep[] = [
  { id: 'ignite', keys: ['kbSpace'], title: 'cIgniteT', body: 'cIgniteB', target: '#g-stagebtn', when: () => state === 'pad' },
  { id: 'throttle', keys: ['W', 'S'], title: 'cThrottleT', body: 'cThrottleB', target: '.g-throttle', when: (f) => f.t > 5 },
  { id: 'pitch', keys: ['A', 'D'], title: 'cPitchT', body: 'cPitchB', target: '.g-attitude', when: (f) => f.altitude() > 1_000 && coachDone.has('throttle') },
  { id: 'prograde', keys: ['F'], title: 'cProgradeT', body: 'cProgradeB', target: '#g-prograde', when: (f) => coachDone.has('pitch') && f.pitch < 86 && f.altitude() > 4_000 },
  { id: 'stage', keys: ['kbSpace'], title: 'cStageT', body: 'cStageB', target: '#g-stagebtn', urgent: true, when: (f) => f.stage < lastStage(f) && f.fuel[f.stage] === 0 },
  { id: 'cut', keys: ['X', 'Z'], title: 'cCutT', body: 'cCutB', target: '.g-throttle', when: (f) => f.altitude() > 110_000 && f.thrust > 0 },
  { id: 'warp', keys: ['.', ','], title: 'cWarpT', body: 'cWarpB', target: '#g-faster', when: (f) => f.thrust === 0 && f.altitude() > 100_000 },
  { id: 'camera', keys: ['C'], title: 'cCamT', body: 'cCamB', target: '#g-cams', when: () => coachDone.has('warp') },
  { id: 'pause', keys: ['Esc'], title: 'cPauseT', body: 'cPauseB', target: '#g-pause', when: () => coachDone.has('camera') },
];

let coachOn = (() => {
  try {
    return localStorage.getItem('afuera-launch-guide-2') !== 'off';
  } catch {
    return true;
  }
})();
const coachDone = new Set<Seen>();
let coachShown: CoachStep | null = null;

function coachSave() {
  try {
    localStorage.setItem('afuera-launch-guide-2', coachOn ? 'on' : 'off');
  } catch {
    /* private mode: the guide just comes back next time */
  }
}

/** The player used a control: its step, if any, is done. */
function saw(what: Seen) {
  if (!flight || coachDone.has(what)) return;
  coachDone.add(what);
  if (coachOn && coachDone.size === COACH.length) {
    // Done for this flight; it comes back on the next one until closed. After whatever the last key says for itself (the pause notice).
    setTimeout(() => toast(t('coachDone'), 5000), 1800);
  }
  coachRender();
}

function coachRender() {
  const f = flight;
  const card = $('#g-coach');
  let step: CoachStep | null = null;
  // One instruction at a time: while the banner asks for a move, the guide waits.
  const urgent = f ? nextAdvice(f) : null;
  if (coachOn && f && !f.end && !resultOpen && !partsOpen && state !== 'setup' && (!urgent || urgent.kind === 'ok')) {
    const open = COACH.filter((c) => !coachDone.has(c.id) && c.when(f));
    step = open.find((c) => c.urgent) ?? open[0] ?? null;
  }
  if (step !== coachShown) {
    for (const el of document.querySelectorAll('.is-coached')) el.classList.remove('is-coached');
    coachShown = step;
    card.hidden = !step;
    if (step) {
      $(step.target).classList.add('is-coached');
      $('#g-coach-n').textContent = fill(t('coachStep'), { n: COACH.indexOf(step) + 1, of: COACH.length });
      const keys = $('#g-coach-keys');
      keys.replaceChildren(
        ...step.keys.map((k) => {
          const kbd = document.createElement('kbd');
          kbd.textContent = k.startsWith('kb') ? t(k as Key) : k;
          return kbd;
        }),
      );
      $('#g-coach-title').textContent = t(step.title);
      $('#g-coach-body').textContent = t(step.body);
    }
  }
}

function coachStart() {
  coachDone.clear();
  coachShown = null;
  if (flight && state === 'flight') coachDone.add('ignite');
  coachRender();
}

$('#g-coach-skip').addEventListener('click', () => coachShown && saw(coachShown.id));
$('#g-coach-off').addEventListener('click', () => {
  coachOn = false;
  coachSave();
  coachShown = null;
  coachRender();
  for (const el of document.querySelectorAll('.is-coached')) el.classList.remove('is-coached');
  $('#g-coach').hidden = true;
});
$('#g-coach-again').addEventListener('click', () => {
  coachOn = true;
  coachSave();
  coachStart();
});


// ---------- the next move, and the autopilot that makes it if you don't ----------
//
// A banner at the top of the map says the one thing to do now, with its key. With the autopilot on (the default) a
// move the player leaves undone is made for them after a few seconds, and the banner counts down to it: the flight
// always gets to orbit, and the player sees each move made with its key until they make it themselves.

let assistOn = (() => {
  try {
    return localStorage.getItem('afuera-launch-assist') !== 'off';
  } catch {
    return true;
  }
})();
type Move = Advice | MoonAdvice;
type MoveKind = Move['kind'];
/** Seconds the autopilot leaves the player before it makes each move. */
const GRACE: Partial<Record<MoveKind, number>> = { kick: 9, prograde: 9, stage: 7, cut: 6, moonPrograde: 9, moonBurn: 9, moonCut: 1 };
/** When the autopilot last made each move: the player's key for it a moment later only confirms it. */
const pilotAt: Partial<Record<MoveKind, number>> = {};
const justPiloted = (kind: MoveKind) => performance.now() - (pilotAt[kind] ?? -1e9) < 4000;
/** Moves that ask for nothing, or for waiting: they leave time as it is. */
const CALM = new Set<MoveKind>(['ok', 'moonKeep', 'moonCoast', 'moonWait', 'moonFuel', 'moonMiss']);
let nextKind: MoveKind | null = null;
let nextSince = 0;

function nextAdvice(f: Flight): Move | null {
  if (state !== 'flight' || missionKey === 'artemis' || paused) return null;
  const a = advice(f);
  if (a) return a.kind === 'cut' && missionKey !== 'orbit' && missionKey !== 'moon' ? null : a;
  if (missionKey === 'moon' && pred) return moonAdvice(f, pred.moonAlt, pred.moonT);
  return null;
}

function assistStep(f: Flight) {
  const a = nextAdvice(f);
  const kind = a?.kind ?? null;
  const now = performance.now();
  if (kind !== nextKind) {
    nextKind = kind;
    nextSince = now;
    // A new move to make: time back to normal, so neither the player nor the autopilot overshoots it.
    if (kind && !CALM.has(kind) && warpIdx > 0) {
      setWarp(0);
      toast(t('warpBack'), 3000);
    }
    return;
  }
  const grace = a && GRACE[a.kind];
  if (!assistOn || !a || grace == null || (now - nextSince) / 1000 < grace) return;
  nextSince = now;
  pilotAt[a.kind] = now;
  if (a.kind === 'stage') pilotAt.stage = now;
  if (a.kind === 'kick') {
    f.prograde = false;
    f.pitch = KICK;
    coachDone.add('pitch');
    toast(t('pilotKick'), 5000);
  } else if (a.kind === 'prograde' || a.kind === 'moonPrograde') {
    if (!f.prograde) togglePrograde();
    pilotAt.prograde = now;
    toast(t('pilotPrograde'), 5000);
  } else if (a.kind === 'stage') {
    separate();
    toast(t('pilotStage'), 5000);
  } else if (a.kind === 'cut' || a.kind === 'moonCut') {
    setThrottle(0);
    coachDone.add('cut');
    toast(t(a.kind === 'cut' ? 'pilotCut' : 'pilotMoonCut'), 5000);
  } else if (a.kind === 'moonBurn') {
    setThrottle(1);
    toast(t('pilotMoonBurn'), 5000);
  }
}

const NEXT_KEYS: Record<MoveKind, string[]> = {
  stage: ['kbSpace'], cut: ['X'], kick: ['D'], prograde: ['F'], lower: ['D'], raise: ['A'], ok: [], falling: ['Z'],
  moonWait: ['.'], moonFuel: [], moonPrograde: ['F'], moonBurn: ['Z'], moonKeep: [], moonReady: ['X'], moonCut: ['X'], moonCoast: ['.'], moonMiss: [],
};

/** Hours and minutes, or days, for a wait. */
function span(s: number): string {
  if (s >= 2 * 86400) return fill(t('daysN'), { n: nf(s / 86400, 1) });
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

function moveText(a: Move): string {
  switch (a.kind) {
    case 'stage': return t('aStage');
    case 'cut': return missionKey === 'moon' ? t('aCutPark') : t('aCut');
    case 'kick': return fill(t('aKick'), { want: nf(a.want), now: nf(a.now) });
    case 'prograde': return t('aPrograde');
    case 'lower': return fill(t('aLower'), { want: nf(a.want), now: nf(a.now) });
    case 'raise': return fill(t('aRaise'), { want: nf(a.want), now: nf(a.now) });
    case 'ok': return t('aOnTrack');
    case 'falling': return t('aFalling');
    case 'moonWait': return fill(t('mWait'), { lead: nf(a.lead), want: nf(MOON_LEAD), wait: span(a.wait) });
    case 'moonFuel': return fill(t('mFuel'), { left: kms(a.left), need: kms(MOON_DV) });
    case 'moonPrograde': return t('mPrograde');
    case 'moonBurn': return t('mBurn');
    case 'moonKeep': return t('mKeep');
    case 'moonReady': return t('mReady');
    case 'moonCut': return t('mCut');
    case 'moonCoast': return fill(t('mCoast'), { wait: span(a.days * 86400) });
    case 'moonMiss': return t('mMiss');
  }
}

function renderNext(f: Flight) {
  const a = nextAdvice(f);
  const el = $('#g-move');
  el.hidden = !a;
  if (!a) return;
  const keysEl = $('#g-move-keys');
  const want = NEXT_KEYS[a.kind].map((k) => (k.startsWith('kb') ? t(k as Key) : k)).join(' ');
  if (keysEl.dataset.k !== want) {
    keysEl.dataset.k = want;
    keysEl.replaceChildren(
      ...NEXT_KEYS[a.kind].map((k) => {
        const kbd = document.createElement('kbd');
        kbd.textContent = k.startsWith('kb') ? t(k as Key) : k;
        return kbd;
      }),
    );
  }
  $('#g-move-text').textContent = moveText(a);
  const grace = GRACE[a.kind];
  const left = grace != null && nextKind === a.kind ? Math.ceil(grace - (performance.now() - nextSince) / 1000) : 0;
  $('#g-move-auto').textContent = assistOn && grace != null && left > 0 ? fill(t('pilotIn'), { s: left }) : '';
  el.classList.toggle('is-calm', a.kind === 'ok' || a.kind === 'moonKeep' || a.kind === 'moonCoast');
}

function setAssist(on: boolean) {
  assistOn = on;
  try {
    localStorage.setItem('afuera-launch-assist', on ? 'on' : 'off');
  } catch {
    /* private mode */
  }
  const b = $('#g-assist');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = t(on ? 'assistOn' : 'assistOff');
}
$('#g-assist').addEventListener('click', () => setAssist(!assistOn));

// ---------- Tornillo: the rocket's parts, mid-flight ----------

let partsOpen = false;
let pausedForParts = false;

/** The Tornillo groups and parts that have left an SLS by now. */
function goneParts(f: Flight) {
  const out: string[] = [];
  if (f.stage >= 1) out.push('boosters');
  if (f.stage >= 2) out.push('core', 'engines', 'lvsa');
  if (!f.shroud) out.push('las', 'ogive', 'esm-fairing');
  return out;
}

function openParts() {
  const f = flight;
  if (!f || state === 'setup' || partsOpen) return;
  partsOpen = true;
  pausedForParts = !paused;
  if (!paused) togglePause();
  toast('');
  $('#g-parts-when').textContent = state === 'pad' ? t('partsPad') : fill(t('partsWhen'), { t: clock(f.t), alt: km(Math.max(0, f.altitude())) });
  const frame = $<HTMLIFrameElement>('#g-parts-frame');
  const none = $('#g-parts-none');
  const sls = f.rocket.key === 'sls';
  frame.hidden = !sls;
  none.hidden = sls;
  if (sls) {
    const src = `/tornillo/?embed=1&lang=${lang}${goneParts(f).length ? `&gone=${goneParts(f).join(',')}` : ''}`;
    if (frame.getAttribute('src') !== src) frame.src = src;
  } else none.textContent = fill(t('partsNone'), { rocket: f.rocket.name });
  $('#g-parts').hidden = false;
  $('#g-parts-resume').focus();
}

function closeParts() {
  if (!partsOpen) return;
  partsOpen = false;
  $('#g-parts').hidden = true;
  if (pausedForParts && paused) togglePause();
  pausedForParts = false;
}

globe.onRocketClick = openParts;
$('#g-parts-resume').addEventListener('click', closeParts);
// In the Moon view the rocket is a dot in the three.js scene.
$('#g-scene').addEventListener('click', (e) => {
  if (!flight || camMode !== 'moon') return;
  const p = view.project(flight.r);
  const box = $('#g-scene').getBoundingClientRect();
  if (p && Math.hypot(e.clientX - box.left - p.x, e.clientY - box.top - p.y) < 18) openParts();
});

function ignite() {
  if (!flight || state !== 'pad') return;
  flight.ignite();
  state = 'flight';
  saw('ignite');
  game.dataset.state = 'flight';
  toast('');
  updateControls();
}

function separate() {
  if (!flight) return;
  if (state === 'pad') return ignite();
  if (flight.separate()) {
    saw('stage');
    view.setRocket(flight.rocket, flight.stage, flight.shroud);
    globe.setRocket(flight.rocket, flight.stage, flight.shroud);
    updateControls();
  }
}

/** Fastest time warp the moment allows: physics with engines or air needs short steps. */
function maxWarp(): number {
  const f = flight;
  if (!f || state !== 'flight') return 1;
  // The last seconds of a burn to the Moon decide whether the path meets it: no skipping them.
  if (f.thrust > 0 && f.orbit().apogee > MOON_READY) return 1;
  if (f.thrust > 0 || f.altitude() < 120_000) return 100;
  const m = f.moon.at(f.t);
  if (norm(sub(f.r, m)) < 90_000_000) return 1000;
  return WARPS.at(-1)!;
}

function setWarp(i: number) {
  warpIdx = Math.max(0, Math.min(WARPS.length - 1, i));
  if (WARPS[warpIdx] > maxWarp()) {
    warpIdx = WARPS.indexOf(maxWarp());
    toast(t('warnWarp'), 2500);
  }
  $('#g-warp-out').textContent = `${nf(WARPS[warpIdx])}×`;
  if (warpIdx > 0 && state === 'flight') saw('warp');
}

function setThrottle(v: number) {
  if (!flight) return;
  flight.throttle = Math.max(0, Math.min(1, v));
  if (state === 'flight') saw(flight.throttle === 0 && coachDone.has('throttle') ? 'cut' : 'throttle');
  $<HTMLInputElement>('#g-throttle').value = String(flight.throttle);
}

function setPitch(deg: number) {
  if (!flight) return;
  flight.prograde = false;
  flight.pitch = Math.max(-90, Math.min(90, deg));
  if (state === 'flight' && flight.pitch < 86) saw('pitch');
  $('#g-prograde').setAttribute('aria-pressed', 'false');
}

function togglePrograde() {
  if (!flight) return;
  if (flight.prograde) {
    flight.pitch = flight.nosePitch();
    flight.prograde = false;
  } else {
    flight.prograde = true;
    if (state === 'flight') {
      // Leaning by hand is behind them once F flies the guide.
      coachDone.add('pitch');
      saw('prograde');
    }
  }
  $('#g-prograde').setAttribute('aria-pressed', String(flight.prograde));
}

function togglePause() {
  if (state === 'setup') return;
  paused = !paused;
  if (paused && state === 'flight' && !partsOpen) saw('pause');
  $('#g-pause').setAttribute('aria-pressed', String(paused));
  toast(paused ? t('paused') : '', paused ? 0 : 1);
}

function updateControls() {
  const f = flight;
  if (!f) return;
  const b = $<HTMLButtonElement>('#g-stagebtn');
  if (state === 'pad') {
    b.textContent = t('ignite');
    b.disabled = false;
  } else {
    const last = f.stage >= f.rocket.stages.length - 1;
    b.textContent = last ? t('noStage') : `${t('stage')} · ${STRINGS[lang].stageNames[f.rocket.stages[f.stage].key]}`;
    b.disabled = last || !!f.end;
  }
}

// ---------- events and results ----------

let toastTimer = 0;
function toast(text: string, ms = 2600) {
  const el = $('#g-toast');
  el.textContent = text;
  clearTimeout(toastTimer);
  if (text && ms) toastTimer = window.setTimeout(() => (el.textContent = ''), ms);
}

function eventText(e: Flight['events'][number]): string {
  const names = STRINGS[lang].stageNames;
  switch (e.key) {
    case 'ignition': return t('evIgnition');
    case 'liftoff': return t('evLiftoff');
    case 'maxq': return fill(t('evMaxq'), { v: `${nf((e.value ?? 0) / 1000, 1)} kPa` });
    case 'stage': return fill(t('evStage'), { v: names[e.name ?? ''] ?? '' });
    case 'burnout': return fill(t('evBurnout'), { v: names[e.name ?? ''] ?? '' });
    case 'shroud': return t('evShroud');
    case 'space': return t('evSpace');
    case 'orbit': return t('evOrbit');
    case 'escape': return t('evEscape');
    case 'moon': return fill(t('evMoon'), { v: km(e.value ?? 0) });
    case 'crash': return fill(t('evCrash'), { v: speed(e.value ?? 0) });
    case 'breakup': return t('evBreakup');
    case 'moonCrash': return fill(t('evMoonCrash'), { v: speed(e.value ?? 0) });
    case 'cutoff': return t('evCutoff');
    case 'relight': return t('evRelight');
    case 'saa': return fill(t('evSaa'), { v: doseRate(e.value ?? 0) });
    case 'innerBelt': return fill(t('evInnerBelt'), { v: doseRate(e.value ?? 0) });
    case 'outerBelt': return fill(t('evOuterBelt'), { v: doseRate(e.value ?? 0) });
    case 'beltsOut': return fill(t('evBeltsOut'), { v: sv(e.value ?? 0) });
  }
}

function takeEvents() {
  const f = flight!;
  const log = $('#g-log');
  while (eventsSeen < f.events.length) {
    const e = f.events[eventsSeen++];
    if (e.key === 'ignition') continue;
    const li = document.createElement('li');
    li.innerHTML = `<time>${t('tPlus')}${clock(e.t)}</time><span></span>`;
    li.querySelector('span')!.textContent = eventText(e);
    log.prepend(li);
    if (e.key === 'shroud' || e.key === 'stage') {
      view.setRocket(f.rocket, f.stage, f.shroud);
      globe.setRocket(f.rocket, f.stage, f.shroud);
    }
    if (['maxq', 'shroud', 'space', 'burnout'].includes(e.key)) toast(eventText(e));
    if (['saa', 'innerBelt', 'outerBelt', 'beltsOut'].includes(e.key)) toast(eventText(e), 6000);
    if (e.key === 'burnout' || e.key === 'stage') updateControls();
  }
}

function missionWon(f: Flight): boolean {
  switch (missionKey) {
    case 'space': return f.has('space');
    case 'orbit': return f.has('orbit');
    case 'escape': return f.has('escape');
    case 'moon': return f.has('moon') || f.end?.kind === 'moonCrash';
    default: return false;
  }
}

function showResult(won: boolean) {
  const f = flight!;
  resultOpen = true;
  paused = true;
  let title = '', text = '';
  const el = f.orbit();
  const dv = kms(f.deltaV());
  if (won) {
    doneSet.add(missionKey);
    try {
      localStorage.setItem('afuera-launch-done', JSON.stringify([...doneSet]));
    } catch {}
    if (missionKey === 'space') [title, text] = [t('winSpace'), fill(t('winSpaceText'), { v: km(Math.max(maxAlt, f.altitude())) })];
    if (missionKey === 'orbit') {
      const period = 2 * Math.PI * Math.sqrt(el.a ** 3 / MU_EARTH);
      [title, text] = [t('winOrbit'), fill(t('winOrbitText'), { a: km(el.apogee), p: km(el.perigee), period: clock(period), dv })];
    }
    if (missionKey === 'escape') [title, text] = [t('winEscape'), fill(t('winEscapeText'), { v: speed(norm(f.v)), dv })];
    if (missionKey === 'moon') {
      if (f.end?.kind === 'moonCrash') [title, text] = [t('winMoonCrash'), fill(t('winMoonCrashText'), { v: speed(f.end.speed) })];
      else [title, text] = [t('winMoon'), fill(t('winMoonText'), { v: km(Math.max(0, f.minMoon)), t: clock(f.minMoonT) })];
    }
  } else if (f.end?.kind === 'breakup') {
    [title, text] = [t('lostBreakup'), fill(t('lostBreakupText'), { q: `${nf(f.q / 1000, 1)} kPa`, a: nf(f.alpha, 1) })];
  } else {
    [title, text] = [t('lostCrash'), fill(t('lostCrashText'), { v: speed(f.end?.speed ?? 0) })];
  }
  $('#g-result').dataset.won = String(won);
  $('#g-result-title').textContent = title;
  // What the crew took, in things people know: a chest X-ray is 0.1 mSv, and the world's natural background
  // about 2.4 mSv a year (UNSCEAR 2008).
  if (f.dose > 0.01) {
    text += ` ${fill(t('radText'), { d: sv(f.dose), x: nf(f.dose / 0.1, f.dose < 1 ? 1 : 0), days: nf(f.dose / (2.4 / 365.25)) })}`;
    if (f.beltDose > 0.01) text += ` ${fill(t('radBelts'), { belts: sv(f.beltDose) })}`;
  }
  $('#g-result-text').textContent = text;
  const stats: [Key, string][] = [
    ['statTime', clock(f.t)],
    ['statMaxQ', `${nf(f.maxQ / 1000, 1)} kPa`],
    ['statMaxG', `${nf(f.maxG, 2)} g`],
    ['statDv', dv],
    ['statDose', sv(f.dose)],
  ];
  $('#g-result-stats').innerHTML = stats.map(([k, v]) => `<div><dt>${t(k)}</dt><dd>${v}</dd></div>`).join('');
  $('#g-next').hidden = !won || missionKey === 'moon';
  $('#g-keep').hidden = !won || !!f.end;
  $('#g-tomoon').hidden = !(won && missionKey === 'orbit' && !f.end);
  $('#g-result').hidden = false;
  $<HTMLButtonElement>('#g-again').focus();
}

$('#g-again').addEventListener('click', () => toPad());
$('#g-change').addEventListener('click', () => toSetup());
$('#g-keys-toggle').addEventListener('click', () => {
  const list = $('#g-keys');
  list.hidden = !list.hidden;
  $('#g-keys-toggle').setAttribute('aria-expanded', String(!list.hidden));
});
$('#g-change2').addEventListener('click', () => toSetup());
$('#g-tomoon').addEventListener('click', () => {
  // Same flight, new goal: the orbit was launched in the Moon's plane, so the Moon is a burn away.
  missionKey = 'moon';
  const [name] = MISSION_TEXT[missionKey];
  $('#g-fmission').textContent = `${t('mission')} · ${t(name)}`;
  resultOpen = false;
  paused = false;
  keepFlying = false;
  $('#g-result').hidden = true;
});
$('#g-keep').addEventListener('click', () => {
  keepFlying = true;
  resultOpen = false;
  paused = false;
  $('#g-result').hidden = true;
});
$('#g-next').addEventListener('click', () => {
  const order: MissionKey[] = ['space', 'orbit', 'escape', 'moon'];
  missionKey = order[Math.min(order.length - 1, order.indexOf(missionKey) + 1)];
  toSetup();
});

// ---------- controls ----------

$('#g-stagebtn').addEventListener('click', () => {
  if (!justPiloted('stage')) separate();
});
$('#g-throttle').addEventListener('input', (e) => setThrottle(Number((e.target as HTMLInputElement).value)));
$('#g-prograde').addEventListener('click', () => {
  if (!(flight?.prograde && justPiloted('prograde'))) togglePrograde();
});
$('#g-slower').addEventListener('click', () => setWarp(warpIdx - 1));
$('#g-faster').addEventListener('click', () => setWarp(warpIdx + 1));
$('#g-pause').addEventListener('click', togglePause);
$('#g-cams').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cam]');
  if (b) setCamera(b.dataset.cam as CameraMode);
});
// Mouse clicks leave the focus where it was, so Space keeps meaning "stage" after clicking a control.
for (const b of document.querySelectorAll<HTMLButtonElement>('#g-controls button')) b.addEventListener('mousedown', (e) => e.preventDefault());
// Hold to keep pitching.
for (const [id, dir] of [['#g-pitch-up', 1], ['#g-pitch-down', -1]] as const) {
  const b = $(id);
  let timer = 0;
  const stop = () => clearInterval(timer);
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const nudge = () => flight && setPitch((flight.prograde ? flight.nosePitch() : flight.pitch) + dir);
    nudge();
    timer = window.setInterval(nudge, 60);
  });
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointerleave', stop);
  b.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (flight) setPitch((flight.prograde ? flight.nosePitch() : flight.pitch) + dir * 2);
    }
  });
}
// Drag on the dial to point the nose.
{
  const dial = $<HTMLCanvasElement>('#g-dial');
  let dragging = false;
  const aim = (e: PointerEvent) => {
    const r = dial.getBoundingClientRect();
    const a = Math.atan2(-(e.clientY - r.top - r.height / 2), e.clientX - r.left - r.width / 2) / DEG;
    setPitch(a > 90 ? 90 : a < -90 ? -90 : a);
  };
  dial.addEventListener('pointerdown', (e) => {
    dragging = true;
    dial.setPointerCapture(e.pointerId);
    aim(e);
  });
  dial.addEventListener('pointermove', (e) => dragging && aim(e));
  dial.addEventListener('pointerup', () => (dragging = false));
}

addEventListener('keydown', (e) => {
  if (game.hidden || state === 'setup') return;
  const target = e.target as HTMLElement;
  if (target.closest?.('dialog[open]')) return;
  const onControl = target.matches?.('button, select, textarea, input:not([type=range])');
  const k = e.key.toLowerCase();
  if (partsOpen) {
    if (k === 'escape') {
      e.preventDefault();
      closeParts();
    }
    return;
  }
  if (k === 'escape' || k === 'p') {
    if (resultOpen) return;
    e.preventDefault();
    togglePause();
    return;
  }
  if (resultOpen) return;
  if (k === ' ' && !onControl) {
    e.preventDefault();
    // The autopilot just dropped a stage: this Space was meant for that one, not the full stage under it.
    if (justPiloted('stage')) return;
    separate();
    return;
  }
  if (target.matches?.('input[type=range]') && k.startsWith('arrow')) return;
  if (['w', 's', 'a', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    e.preventDefault();
    keys.add(k);
    // A tap counts for the guide's throttle step, even one shorter than a frame.
    if (state === 'flight' && ['w', 's', 'arrowup', 'arrowdown'].includes(k)) saw('throttle');
    // A tap is shorter than a frame and the loop only sees held keys: each press moves something by itself.
    if (state === 'flight' && flight && !e.repeat) {
      const base = flight.prograde ? flight.nosePitch() : flight.pitch;
      if (k === 'a' || k === 'arrowleft') setPitch(base + 1);
      if (k === 'd' || k === 'arrowright') setPitch(base - 1);
      if (k === 'w' || k === 'arrowup') setThrottle(flight.throttle + 0.05);
      if (k === 's' || k === 'arrowdown') setThrottle(flight.throttle - 0.05);
    }
  }
  if (k === 'z') {
    setThrottle(1);
    if (state === 'flight' && coachDone.has('throttle')) saw('cut');
  }
  if (k === 'x') setThrottle(0);
  if (k === 'f' && !(flight?.prograde && justPiloted('prograde'))) togglePrograde();
  if (k === ',' || k === '<') setWarp(warpIdx - 1);
  if (k === '.' || k === '>') setWarp(warpIdx + 1);
  if (k === 'c') {
    const order: CameraMode[] = ['rocket', 'earth', 'moon'];
    setCamera(order[(order.indexOf(camMode) + 1) % order.length]);
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

// ---------- HUD ----------

const stat = (label: string, value: string, cls = '') => `<div class="g-stat ${cls}"><span class="g-k">${label}</span><span class="g-v">${value}</span></div>`;

function renderHud() {
  const f = flight!;
  const z = f.altitude();
  const el = f.orbit();
  const vrel = norm(relativeVelocity(f.r, f.v));
  const warnQ = f.q > f.rocket.qLimit * 0.75;
  const warnA = f.q * f.alpha > Q_ALPHA_LIMIT * 0.6;
  const parts = [
    stat(t('tPlus'), clock(f.t)),
    stat(t('altitude'), km(z)),
    stat(t('speed'), speed(norm(f.v))),
    stat(t('surfaceSpeed'), speed(vrel)),
    stat(t('apogee'), el.energy >= 0 ? t('escapeValue') : el.apogee < 0 ? t('underground') : km(el.apogee)),
    stat(t('perigee'), el.perigee < 0 ? t('underground') : km(el.perigee)),
    stat(t('dv'), kms(f.deltaV())),
    stat(t('accel'), `${nf(f.accel / G0, 2)} g`),
    stat(t('q'), `${nf(f.q / 1000, 1)} kPa`, warnQ || warnA ? 'g-hot' : ''),
    stat(t('mass'), tons(f.mass())),
    stat(t('radiation'), f.rad ? doseRate(f.rad.rate) : '—', f.rad && f.rad.trapped > 0.05 ? 'g-hot' : ''),
    stat(t('doseTotal'), sv(f.dose)),
  ];
  if (missionKey === 'moon') {
    const m = f.moon.at(f.t);
    parts.push(stat(t('moonDist'), km(norm(sub(f.r, m)))));
    if (f.released && z > 100_000) parts.push(stat(t('moonPhase'), `${nf(f.moonPhase())}°`));
  }
  $('#g-hud').innerHTML = parts.join('');
  $('#g-throttle-out').textContent = `${nf(f.throttle * 100)} %`;
  $('#g-pitch-out').textContent = `${nf(f.nosePitch())}°`;

  // Warnings take the toast while they hold.
  const empty = f.released && !f.end && f.stage < f.rocket.stages.length - 1 && f.fuel[f.stage] === 0 && !(f.rocket.stages[f.stage].parallel && f.fuel[f.stage + 1] > 0 && f.thrust > 0);
  const boosterEmpty = f.rocket.stages[f.stage]?.parallel && f.fuel[f.stage] === 0;
  // The banner already asks for the empty stage when the advice runs; the toast says it only otherwise.
  const said = nextAdvice(f)?.kind === 'stage';
  const warn = warnA ? t('warnAlpha') : warnQ ? t('warnQ') : (empty || boosterEmpty) && !said ? t('warnEmpty') : '';
  if (warn) toast(warn, 700);
  // The big orange button only while it is the thing to press: on the pad, or with a stage run dry.
  $('#g-stagebtn').classList.toggle('is-quiet', state === 'flight' && !empty && !boosterEmpty);

  // Mission progress.
  let goal = '', bar = 0, hint = '';
  if (missionKey === 'space') {
    goal = fill(t('goalSpace'), { v: km(maxAlt) });
    bar = maxAlt / 100_000;
  } else if (missionKey === 'orbit') {
    goal = el.perigee < 0 ? t('goalOrbitLow') : fill(t('goalOrbit'), { v: km(el.perigee) });
    bar = (el.perigee + R_EARTH) / (R_EARTH + 140_000);
    bar = Math.max(0, (bar - 0.5) * 2);
  } else if (missionKey === 'escape') {
    goal = fill(t('goalEscape'), { v: `${nf(el.energy / 1e6, 1)} MJ/kg` });
    bar = 1 + el.energy / (MU_EARTH / R_EARTH);
  } else if (missionKey === 'moon') {
    const p = pred && pred.moonAlt < 380_000_000 ? pred.moonAlt : Infinity;
    goal = isFinite(p) ? fill(t('goalMoon'), { v: km(Math.max(0, p)) }) : t('goalMoonNone');
    bar = isFinite(p) ? 1 - Math.max(0, p - MOON_GOAL) / 380_000_000 : 0;
  }
  if (state === 'pad' && !coachOn) hint = t('padHint');
  renderNext(f);
  $('#g-fgoal').textContent = goal;
  $('#g-fbar').style.transform = `scaleX(${Math.max(0, Math.min(1, bar))})`;
  $('#g-fhint').textContent = hint;
}

function drawDial() {
  const f = flight!;
  const c = $<HTMLCanvasElement>('#g-dial');
  const dpr = Math.min(2, devicePixelRatio);
  const size = c.clientWidth || 150;
  if (c.width !== Math.round(size * dpr)) {
    c.width = Math.round(size * dpr);
    c.height = Math.round(size * dpr);
  }
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  const cx = size / 2, cy = size / 2, R = size / 2 - 14;
  const up = unit(f.r);
  const h = unit(cross(f.n0, up));
  const ang = (v: V3) => Math.atan2(dot(v, up), dot(v, h));
  const at = (a: number, r: number) => [cx + Math.cos(a) * r, cy - Math.sin(a) * r];
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(238,241,246,0.14)';
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.stroke();
  // Horizon.
  g.strokeStyle = 'rgba(238,241,246,0.32)';
  g.beginPath();
  g.moveTo(cx - R, cy);
  g.lineTo(cx + R, cy);
  g.stroke();
  g.fillStyle = 'rgba(154,164,180,1)';
  g.font = '10px "IBM Plex Mono", monospace';
  g.fillText(t('horizon'), cx - R + 2, cy + 12);
  // Guide: where to point the nose now, an accent notch on the rim, named.
  const ga = f.guide() * DEG;
  const [g1x, g1y] = at(ga, R - 7), [g2x, g2y] = at(ga, R + 7);
  g.strokeStyle = '#ff6a3d';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(g1x, g1y);
  g.lineTo(g2x, g2y);
  g.stroke();
  const label = (text: string, a: number, color: string) => {
    const [lx, ly] = at(a, R + 9);
    const w = g.measureText(text).width;
    g.fillStyle = color;
    g.fillText(text, Math.max(1, Math.min(size - w - 1, Math.cos(a) >= 0 ? lx + 2 : lx - w - 2)), Math.max(9, Math.min(size - 2, ly + (Math.sin(a) >= 0 ? -3 : 10))));
  };
  label(t('guide'), ga, '#ff8a63');
  // Velocity, where the rocket is really going (over the ground in the air, orbital above): a light-blue ring.
  const vref = velocityReference(f.r, f.v);
  if (f.released && norm(vref) > 30) {
    const va = ang(vref);
    const [vx, vy] = at(va, R);
    g.strokeStyle = '#7fd1ff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(vx, vy, 5, 0, Math.PI * 2);
    g.stroke();
    if (Math.abs(va - ga) > 0.35) label(t('velocity'), va, '#7fd1ff');
  }
  // Nose.
  const d = f.direction(f.r, f.v);
  const [nx, ny] = at(ang(d), R - 4);
  g.strokeStyle = '#eef1f6';
  g.lineWidth = 2.5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(nx, ny);
  g.stroke();
}

// ---------- the loop ----------

let last = performance.now();
let hudClock = 0;

function frameFor(f: Flight): Frame {
  const ms = f.setup.epoch + f.t * 1000;
  const sun = sunUnit(ms);
  const z = altitude(f.r);
  const along = dot(f.r, sun);
  const perp = norm(sub(f.r, [sun[0] * along, sun[1] * along, sun[2] * along]));
  const running = f.running();
  const lvl = running.length ? Math.max(...running.map((i) => f.level(i))) : 0;
  return {
    r: f.r,
    dir: f.direction(f.r, f.v),
    n0: f.n0,
    spin: spinAngle(f.setup.epoch, f.t),
    sun,
    moon: f.moon.at(f.t),
    thrust: f.thrust > 0 ? lvl : 0,
    vacuum: 1 - Math.min(1, (z < 150_000 ? atmosphere(z).p : 0) / P0),
    shadow: along < 0 && perp < R_EARTH,
  };
}

/** How much of the stage's bottom the HUD and controls cover when they float over it (wide layout). */
function coveredBottom() {
  const stage = $('#g-stage').getBoundingClientRect();
  $('#g-stage').style.setProperty('--g-controls-h', `${$('#g-controls').offsetHeight}px`);
  // The readouts at the bottom left take room from the cards above them.
  const hud = $('#g-hud');
  const hudLeft = !hud.hidden && hud.getBoundingClientRect().left < stage.left + stage.width / 2;
  $('#g-stage').style.setProperty('--g-hud-h', hudLeft ? `${hud.offsetHeight + 8}px` : '0px');
  let top = stage.bottom;
  for (const id of ['#g-hud', '#g-controls']) {
    const el = $(id);
    if (el.hidden || getComputedStyle(el).position !== 'absolute') continue;
    top = Math.min(top, el.getBoundingClientRect().top);
  }
  return Math.round(Math.max(0, Math.min(stage.height * 0.55, stage.bottom - top)));
}

let setupMoon: V3 | null = null;
let setupMoonEpoch = 0;

function tick(now: number) {
  requestAnimationFrame(tick);
  if (game.hidden) {
    last = now;
    return;
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const f = flight;
  if (f && state === 'flight' && !paused) {
    // Steering keys.
    if (keys.has('w') || keys.has('arrowup')) setThrottle(f.throttle + dt * 0.6);
    if (keys.has('s') || keys.has('arrowdown')) setThrottle(f.throttle - dt * 0.6);
    const base = f.prograde ? f.nosePitch() : f.pitch;
    if (keys.has('a') || keys.has('arrowleft')) setPitch(base + dt * 14);
    if (keys.has('d') || keys.has('arrowright')) setPitch(base - dt * 14);
    // Time.
    const cap = maxWarp();
    if (WARPS[warpIdx] > cap) setWarp(WARPS.indexOf(cap));
    f.advance(dt * WARPS[warpIdx]);
    assistStep(f);
    maxAlt = Math.max(maxAlt, f.altitude());
    if (f.released) {
      view.pushTrail(f.r);
      globe.pushTrail(f.r, spinAngle(f.setup.epoch, f.t));
    }
    takeEvents();
    predClock -= dt;
    if (predClock <= 0 && f.released && !f.end) {
      pred = predict(f);
      view.setPrediction(pred.points, pred.times, (tt) => f.moon.at(tt));
      globe.setPrediction(pred.points);
      predClock = f.thrust > 0 ? 0.12 : 0.3;
    }
    if (f.end) {
      view.setPrediction([], [], null);
      globe.setPrediction([]);
    }
    if (!resultOpen && (f.end || (!keepFlying && missionWon(f)))) showResult(missionWon(f));
  }
  if (f) {
    hudClock -= dt;
    if (hudClock <= 0) {
      renderHud();
      hudClock = 0.1;
      globe.insetBottom = coveredBottom();
      coachRender();
    }
    drawDial();
  }
  let frame: Frame;
  if (f) frame = frameFor(f);
  else {
    if (!setupMoon || setupMoonEpoch !== epoch) {
      setupMoonEpoch = epoch;
      setupMoon = new Flight(setupOf()).moon.at(0);
    }
    const s = site();
    const r = padPosition(s, epoch, 0);
    frame = { r, dir: unit(r), n0: [0, 0, 1], spin: spinAngle(epoch, 0), sun: sunUnit(epoch), moon: setupMoon, thrust: 0, vacuum: 0, shadow: false };
    globe.setSites([
      ...SITES.map((p, i) => ({ lat: p.lat, lon: p.lon, on: !customSite && i === siteIndex, name: STRINGS[lang].sites[p.key] })),
      ...(customSite ? [{ lat: customSite.lat, lon: customSite.lon, on: true, name: latLon(customSite) }] : []),
    ]);
  }
  if (f) globe.setSites([]);
  if (camMode === 'moon') view.render(frame, dt);
  else globe.render(frame);
}

// ---------- language, about, the Artemis I replay ----------

function applyLanguage() {
  document.documentElement.lang = lang;
  for (const el of game.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.dataset.t as Key);
  for (const el of document.querySelectorAll<HTMLElement>('#g-about [data-t]')) el.textContent = t(el.dataset.t as Key);
  $('#g-parts-frame').title = t('partsLabel');
  setAssist(assistOn);
  $('#g-move-keys').dataset.k = '';
  for (const el of document.querySelectorAll<HTMLElement>('[data-glang]')) el.hidden = el.dataset.glang !== lang;
  $('#g-language').textContent = t('language');
  if (state === 'setup') {
    computeEpoch();
    renderSetup();
  } else {
    const [name] = MISSION_TEXT[missionKey];
    $('#g-fmission').textContent = `${t('mission')} · ${t(name)}`;
    updateControls();
    $('#g-log').innerHTML = '';
    eventsSeen = 0;
  }
}
$('#g-language').addEventListener('click', () => {
  lang = lang === 'en' ? 'es' : 'en';
  try {
    localStorage.setItem('afuera-lang', lang);
  } catch {}
  applyLanguage();
});
const about = $<HTMLDialogElement>('#g-about');
$('#g-about-open').addEventListener('click', () => {
  if (state === 'flight' && !paused) togglePause();
  about.showModal();
});
$('#g-about-close').addEventListener('click', () => about.close());

let replayLoaded = false;
async function route() {
  const replay = $('#replay');
  if (location.hash === '#artemis-i') {
    if (state === 'flight' && !paused) togglePause();
    game.hidden = true;
    replay.hidden = false;
    document.body.classList.add('replay');
    if (!replayLoaded) {
      replayLoaded = true;
      // The replay's stylesheet as its own file, linked only when the replay opens (a CSS import inside a lazy chunk
      // is not emitted by the build).
      await new Promise((done) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = vueloCss;
        link.onload = link.onerror = done;
        document.head.append(link);
      });
      await import('../vuelo/app.ts');
    }
    dispatchEvent(new Event('resize'));
  } else if (replayLoaded) {
    // The replay keeps its own renderers running; a fresh page is the clean way back.
    location.reload();
  } else {
    game.hidden = false;
    replay.hidden = true;
  }
}
addEventListener('hashchange', route);

applyLanguage();
toSetup();
route();
requestAnimationFrame(tick);

// Development only: lets a browser check jump the flight ahead.
if (import.meta.env.DEV) (window as unknown as { lanzar: object }).lanzar = { flight: () => flight, setCamera, globe, coach: coachRender, setPitch };
