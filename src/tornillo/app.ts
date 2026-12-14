// Tornillo: NASA's Space Launch System split into clickable parts. Click a part and its card opens at the
// top left; click another and the card swaps to it. The model is built by scripts/tornillo/build_sls.py.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PARTS, PART_BY_ID, GROUPS, SUBGROUPS, type Part, type Finish, type Group } from './parts.ts';
import { STRINGS, fill, metres, type Lang, type StringKey } from './i18n.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;

let lang: Lang = (navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
const t = (key: StringKey) => STRINGS[lang][key];

const ACCENT = new THREE.Color('#ed4e22');
const HOVER = new THREE.Color('#ffb46b');

const FINISHES: Record<Finish, THREE.MeshStandardMaterialParameters> = {
  white: { color: '#e6e4de', roughness: 0.55, metalness: 0.0 },
  foam: { color: '#c4612b', roughness: 0.85, metalness: 0.0 },
  metal: { color: '#9aa0a8', roughness: 0.35, metalness: 0.8 },
  dark: { color: '#2b2e34', roughness: 0.6, metalness: 0.3 },
  nozzle: { color: '#4d5158', roughness: 0.4, metalness: 0.7 },
  copper: { color: '#a8774c', roughness: 0.45, metalness: 0.7 },
  gold: { color: '#c39b45', roughness: 0.45, metalness: 0.6 },
  panel: { color: '#1c2b55', roughness: 0.35, metalness: 0.4 },
  ablator: { color: '#3a2a22', roughness: 0.9, metalness: 0.0 },
  silver: { color: '#c7cad0', roughness: 0.4, metalness: 0.6 },
  gray: { color: '#878c94', roughness: 0.6, metalness: 0.2 },
};

/** How far each part travels (metres, Y up) when the rocket is fully pulled apart. */
const STACK: Record<string, number> = {
  lvsa: 3, 'lvsa-frangible-joint': 3, 'lvsa-cameras': 3, rl10: 7, 'rl10-nozzle-ext': 7, 'icps-lox': 9, 'icps-small-tank': 9, 'icps-lh2': 11, osa: 14, 'osa-cubesats': 14, 'osa-brackets': 14, 'osa-avionics': 14, 'esm-engine': 16, 'esm-aux-thrusters': 16, 'esm-body': 17, 'esm-structure': 17, 'esm-tanks': 17, 'esm-water-tanks': 17, 'esm-gas-tanks': 17, 'esm-radiators': 17, 'esm-rcs': 17,
  'esm-solar-arrays': 17, 'esm-fairing': 17, 'orion-heatshield': 20, 'orion-cm': 22, 'cm-docking-tunnel': 22, 'cm-fbc-chutes': 22, 'cm-drogue-chutes': 22, 'cm-pilot-chutes': 22, 'cm-main-chutes': 22, 'cm-rcs': 22, 'cm-windows': 22, 'cm-side-hatch': 22, 'cm-seats': 22, 'cm-uprighting-bags': 22, 'cm-uprighting-helium': 22, 'cm-backshell-tiles': 22.4, 'orion-heatshield-blocks': 19.6, ogive: 26,
};
const RADIAL: Record<string, number> = { 'esm-fairing': 4, 'esm-solar-arrays': 1.2, 'osa-cubesats': 1.5, 'osa-brackets': 1.5, 'osa-avionics': 1.5 };
/** Each engine also opens up: [metres away from its own axis, metres up], on top of the drop below the core stage. */
const ENGINE_SPREAD: Record<string, [number, number]> = {
  'rs25-aft-manifold': [0, -0.7], 'rs25-feed-ducts': [0, 0], 'rs25-lines': [0.3, -0.2], 'rs25-mcc': [0, 0.9], 'rs25-mcc-liner': [0, 0.9], 'rs25-main-injector': [0, 0.9], 'rs25-main-injector-baffles': [0, 0.9], 'rs25-asi': [0, 0.9],
  'rs25-hgm': [0, 1.7], 'rs25-gimbal': [0, 2.6], 'rs25-controller': [1.1, 0.6], 'rs25-valves': [0.8, 1.2],
  'rs25-hpftp': [1.0, 0.9], 'rs25-hpotp': [1.0, 0.9],
  'rs25-hpftp-impellers': [1.0, 0.9], 'rs25-hpftp-turbine': [1.0, 0.9], 'rs25-hpotp-impellers': [1.0, 0.9], 'rs25-hpotp-turbine': [1.0, 0.9], 'rs25-fuel-preburner': [1.0, 1.9], 'rs25-ox-preburner': [1.0, 1.9],
  'rs25-fpb-injector': [1.0, 1.9], 'rs25-opb-injector': [1.0, 1.9], 'rs25-preburner-asi': [1.0, 1.9],
  'rs25-lpftp': [1.4, 1.3], 'rs25-lpotp': [1.4, 1.3], 'rs25-tvc': [1.2, 2.2],
};

/** X-ray: the outer shells (cases, tank walls, fairings, skirts) turn see-through so what they hold shows. */
const SHELLS = new Set([
  'las-nose', 'las-acm', 'las-jettison-motor', 'las-abort-motor', 'las-adapter', 'ogive', 'orion-cm', 'cm-backshell-tiles', 'esm-fairing', 'esm-body',
  'osa', 'lvsa', 'core-fwd-skirt', 'lox-fwd-dome', 'core-lox-tank', 'lox-aft-dome', 'intertank', 'lh2-fwd-dome', 'core-lh2-tank',
  'lh2-aft-dome', 'core-engine-section', 'boattail', 'srb-nose', 'srb-fwd-skirt', 'srb-fwd-segment', 'srb-center-segment',
  'srb-aft-segment', 'srb-field-joints', 'srb-insulation', 'srb-aft-skirt',
]);

interface Piece {
  mesh: THREE.Mesh;
  part: Part;
  inst: number;
  copies: number;
  box: THREE.Box3; // at rest
  apart: THREE.Vector3; // offset when fully pulled apart
}

const pieces: Piece[] = [];
const byPart = new Map<string, Piece[]>();
let selected: Piece | null = null;
let hovered: Piece | null = null;
let isolated = false;
let xray = false;
const hiddenParts = new Set<string>(); // parts the visitor hid to see behind or inside them
// Section view: a plane fixed in the scene, horizontal or vertical, that the visitor slides across the rocket. What
// lies on one side is clipped away; the inside faces the cut exposes are hatched so the cut reads as solid.
let cutOn = false;
let cutAxis: 'h' | 'v' = 'h';
let cutPos = 0.5; // 0..1 across the model
let cutFlip = false;
const cutPlane = new THREE.Plane();
const capUniform = { value: 0 };
const bandUniform = { value: 0.1 }; // how deep (m) behind the cut the hatching reaches: the 'wall' in section
let model: THREE.Object3D | null = null;
let explode = 0;

// ---------- scene ----------

const canvas = $<HTMLCanvasElement>('#scene');
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch {
  $('#status').textContent = t('noGl');
  throw new Error('webgl');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = backdrop();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const sun = new THREE.DirectionalLight('#fff4e6', 2.2);
sun.position.set(60, 120, 80);
scene.add(sun, new THREE.HemisphereLight('#bcd0ff', '#1a1410', 0.6));

const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 2000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 3;
controls.maxDistance = 420;
controls.target.set(0, 47, 0);

// The picked part (and its copies) gets an outline, which reads on any colour and shows through the fairings
// when the part is hidden inside; the hovered one gets a fainter one.
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const outline = new OutlinePass(new THREE.Vector2(innerWidth, innerHeight), scene, camera);
Object.assign(outline, { edgeStrength: 9, edgeGlow: 0.6, edgeThickness: 2.2 });
outline.visibleEdgeColor.set('#ff7a3d');
outline.hiddenEdgeColor.set('#b8481f');
const hoverOutline = new OutlinePass(new THREE.Vector2(innerWidth, innerHeight), scene, camera);
Object.assign(hoverOutline, { edgeStrength: 3, edgeGlow: 0, edgeThickness: 1 });
hoverOutline.visibleEdgeColor.set('#ffd9b8');
hoverOutline.hiddenEdgeColor.set('#7a6656');
composer.addPass(hoverOutline);
composer.addPass(outline);
composer.addPass(new OutputPass());

function backdrop() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d')!;
  const fill = g.createLinearGradient(0, 0, 0, 256);
  fill.addColorStop(0, '#05070d');
  fill.addColorStop(0.45, '#101624');
  fill.addColorStop(1, '#05070d');
  g.fillStyle = fill;
  g.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(Math.min(devicePixelRatio, 2));
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function homeView() {
  // Fit the rocket's ~100 m (and more when pulled apart) in the viewport height.
  const height = 100 + explode * 34;
  const fit = (height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * (camera.aspect < 0.8 ? 1.45 : 1.08);
  // On tall screens the title sits over the top of the rocket: aim higher so the rocket sits lower.
  const target = new THREE.Vector3(0, 47 + explode * 12 + (camera.aspect < 0.8 ? 5 : 0), 0);
  const position = target.clone().add(new THREE.Vector3(0.62, 0.12, 1).normalize().multiplyScalar(fit));
  return { target, position };
}

// ---------- camera moves ----------

let tween: { t0: number; ms: number; fromT: THREE.Vector3; toT: THREE.Vector3; fromP: THREE.Vector3; toP: THREE.Vector3 } | null = null;

function flyTo(target: THREE.Vector3, position: THREE.Vector3) {
  if (reducedMotion()) {
    controls.target.copy(target);
    camera.position.copy(position);
    return;
  }
  tween = { t0: performance.now(), ms: 750, fromT: controls.target.clone(), toT: target, fromP: camera.position.clone(), toP: position };
}

function focusOn(piece: Piece) {
  const box = new THREE.Box3().setFromObject(piece.mesh);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const distance = THREE.MathUtils.clamp(Math.max(size.x, size.y, size.z) * 2.6 + 8, 12, 170);
  const dir = camera.position.clone().sub(controls.target).normalize();
  flyTo(centre, centre.clone().add(dir.multiplyScalar(distance)));
}

// ---------- loading ----------

const draco = new DRACOLoader().setDecoderPath('/tornillo/draco/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const status = $('#status');
status.textContent = fill(t('loading'), { p: '' });

loader.load(
  '/tornillo/sls.glb',
  (gltf) => {
    status.textContent = '';
    gltf.scene.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const mesh = o as THREE.Mesh;
      const [id, inst] = mesh.name.split('#');
      const part = PART_BY_ID.get(id);
      if (!part) return;
      const mat = new THREE.MeshStandardMaterial({ ...FINISHES[part.finish], side: THREE.DoubleSide, emissive: '#000000' });
      mat.onBeforeCompile = hatchCut;
      mesh.material = mat;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!.clone();
      const piece: Piece = { mesh, part, inst: Number(inst), copies: 0, box, apart: new THREE.Vector3() };
      pieces.push(piece);
      if (!byPart.has(id)) byPart.set(id, []);
      byPart.get(id)!.push(piece);
    });
    for (const list of byPart.values()) {
      list.sort((a, b) => a.inst - b.inst);
      list.forEach((p) => (p.copies = list.length));
    }
    for (const p of pieces) p.apart = apartOffset(p);
    scene.add(gltf.scene);
    model = gltf.scene;
    const home = homeView();
    controls.target.copy(home.target);
    camera.position.copy(home.position);
    document.body.dataset.ready = '';
    if (!applyLinkState()) openFromHash();
  },
  (event) => {
    if (event.total) status.textContent = fill(t('loading'), { p: `${Math.round((event.loaded / event.total) * 100)} %` });
  },
  () => {
    status.textContent = t('loadFailed');
  },
);

function apartOffset({ part, box, inst }: Piece): THREE.Vector3 {
  const c = box.getCenter(new THREE.Vector3());
  const out = new THREE.Vector3(c.x, 0, c.z);
  const radial = out.lengthSq() > 0.01 ? out.normalize() : out.set(0, 0, 0);
  switch (part.group) {
    case 'las':
      return new THREE.Vector3(0, 30, 0);
    case 'orion':
    case 'upper':
      return radial.multiplyScalar(RADIAL[part.id] ?? 0).setY(STACK[part.id] ?? 0);
    case 'engines': {
      // Drop below the core stage, then open the engine up around its own axis (the nozzle's).
      const axis = byPart.get('rs25-nozzle')?.[inst]?.box.getCenter(new THREE.Vector3()) ?? c;
      const [spread, up] = ENGINE_SPREAD[part.id] ?? [0, 0];
      const side = new THREE.Vector3(c.x - axis.x, 0, c.z - axis.z);
      if (side.lengthSq() < 0.0004) side.set(0, 0, 0);
      else side.normalize();
      return radial.multiplyScalar(1.5).setY(-7 + up).add(side.multiplyScalar(spread));
    }
    case 'boosters':
      return new THREE.Vector3(Math.sign(c.x) * 7, (c.y - 27) * 0.12, 0);
    default:
      return new THREE.Vector3(0, (c.y - 35) * 0.06, 0);
  }
}

function applyExplode() {
  for (const p of pieces) p.mesh.position.copy(p.apart).multiplyScalar(explode);
}

// ---------- looks ----------

function paint() {
  const others = selected !== null && isolated;
  for (const p of pieces) {
    const m = p.mesh.material as THREE.MeshStandardMaterial;
    const samePart = selected !== null && p.part === selected.part;
    let glow = 0;
    let colour = ACCENT;
    if (p === selected) glow = 0.22;
    else if (samePart) glow = 0.1;
    if (p === hovered && p !== selected) {
      glow = Math.max(glow, 0.12);
      colour = HOVER;
    }
    m.emissive.copy(colour).multiplyScalar(glow);
    const ghost = others && !samePart;
    const seeThrough = xray && SHELLS.has(p.part.id) && !ghost;
    m.transparent = ghost || seeThrough;
    m.opacity = ghost ? 0.07 : seeThrough ? (samePart ? 0.3 : 0.1) : 1;
    m.depthWrite = !ghost && !seeThrough;
  }
  outline.selectedObjects = selected ? byPart.get(selected.part.id)!.map((p) => p.mesh) : [];
  hoverOutline.selectedObjects = hovered && hovered.part !== selected?.part ? [hovered.mesh] : [];
}

// ---------- the card ----------

const card = $('#card');
const intro = $('#intro');

function partIndex(part: Part) {
  return PARTS.indexOf(part);
}

function renderCard() {
  if (!selected) {
    card.hidden = true;
    intro.hidden = false;
    return;
  }
  const { part, inst, copies, box } = selected;
  const i = partIndex(part);
  $('#card-index').textContent = `${String(i + 1).padStart(2, '0')} / ${PARTS.length}`;
  $('#card-group').textContent = GROUPS[part.group][lang];
  $('#card-name').textContent = part.name[lang];
  const copy = $('#card-copy');
  copy.hidden = copies < 2;
  copy.textContent = copies > 1 ? `${fill(t('copyOf'), { n: copies })} · #${inst + 1}` : '';
  $('#card-text').textContent = part.text[lang];
  const facts = $('#card-facts');
  facts.replaceChildren(
    ...(part.facts ?? []).flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k[lang];
      const dd = document.createElement('dd');
      dd.textContent = v[lang];
      return [dt, dd];
    }),
  );
  facts.hidden = !part.facts?.length;
  const size = box.getSize(new THREE.Vector3());
  $('#card-measure').textContent = `${fill(t('tall'), { h: metres(size.y, lang) })} · ${fill(t('wide'), { w: metres(Math.max(size.x, size.z), lang) })}`;
  const source = $('#card-source');
  source.dataset.source = part.source;
  source.textContent = t(part.source === 'nasa' ? 'sourceNasa' : part.source === 'rebuilt' ? 'sourceRebuilt' : 'sourceMixed');
  source.title = t(part.source === 'nasa' ? 'sourceNasaTip' : part.source === 'rebuilt' ? 'sourceRebuiltTip' : 'sourceMixedTip');
  $('#card-isolate').textContent = isolated ? t('showAll') : t('isolate');
  $('#card-isolate').setAttribute('aria-pressed', String(isolated));
  $('#card-hide').title = t('hideTip');
  intro.hidden = true;
  card.hidden = false;
}

function pop() {
  if (reducedMotion()) return;
  card.classList.remove('pop');
  void card.offsetWidth;
  card.classList.add('pop');
}

function select(piece: Piece | null, focus = false) {
  const changed = piece !== selected;
  if (piece && hiddenParts.has(piece.part.id)) setHidden(piece.part.id, false);
  selected = piece;
  if (!piece) isolated = false;
  renderCard();
  renderList();
  paint();
  if (piece && changed) pop();
  if (piece && focus) focusOn(piece);
  history.replaceState(null, '', piece ? `#${piece.part.id}${piece.inst ? `.${piece.inst + 1}` : ''}` : location.pathname);
}

function step(delta: number) {
  const i = selected ? partIndex(selected.part) : -1;
  const next = PARTS[(i + delta + PARTS.length) % PARTS.length];
  select(byPart.get(next.id)![0], true);
}

function openFromHash() {
  const m = /^#([\w-]+)(?:\.(\d+))?$/.exec(location.hash);
  if (!m || !byPart.has(m[1])) return;
  const list = byPart.get(m[1])!;
  select(list[Math.min(list.length - 1, Math.max(0, Number(m[2] ?? 1) - 1))], true);
}

addEventListener('hashchange', openFromHash);
$('#card-close').addEventListener('click', () => select(null));
$('#card-next').addEventListener('click', () => step(1));
$('#card-prev').addEventListener('click', () => step(-1));
$('#card-focus').addEventListener('click', () => selected && focusOn(selected));
$('#card-isolate').addEventListener('click', () => {
  isolated = !isolated;
  renderCard();
  paint();
});

// ---------- hiding parts ----------

function setHidden(id: string, hide: boolean) {
  if (hide) hiddenParts.add(id);
  else hiddenParts.delete(id);
  for (const p of byPart.get(id) ?? []) p.mesh.visible = !hide;
  renderUnhide();
}

function renderUnhide() {
  const b = $('#unhide');
  b.hidden = hiddenParts.size === 0;
  b.textContent = fill(t('unhide'), { n: hiddenParts.size });
  for (const el of list.querySelectorAll<HTMLButtonElement>('button[data-part]')) el.classList.toggle('is-hidden', hiddenParts.has(el.dataset.part!));
}

function hideSelected() {
  if (!selected) return;
  const id = selected.part.id;
  if (hovered?.part.id === id) hovered = null;
  tip.hidden = true;
  select(null);
  setHidden(id, true);
  paint();
}

$('#card-hide').addEventListener('click', hideSelected);

// ---------- section view ----------

// With the cut on, a part's back faces show through the opening. The ones right at the plane stand for the wall in
// section and are hatched like a cut in a technical drawing; the rest is the inside, drawn a little darker. Shells
// here have no thickness and many meshes are not watertight, so this stands in for stencil caps.
function hatchCut(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uCut = capUniform;
  shader.uniforms.uBand = bandUniform;
  shader.fragmentShader = 'uniform float uCut;\nuniform float uBand;\n' + shader.fragmentShader.replace(
    '#include <dithering_fragment>',
    `#include <dithering_fragment>
    #if NUM_CLIPPING_PLANES > 0
    if (uCut > 0.5 && !gl_FrontFacing) {
      float depth = clippingPlanes[0].w - dot(vClipPosition, clippingPlanes[0].xyz);
      if (depth < uBand) {
        float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 8.0));
        gl_FragColor = vec4(mix(diffuseColor.rgb * 0.35, diffuseColor.rgb * 0.85, stripe), 1.0);
      } else {
        gl_FragColor.rgb *= 0.72;
      }
    }
    #endif`,
  );
}

// An accent outline marks where the plane is.
const cutSheet = new THREE.Group();
{
  const edge = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0), new THREE.Vector3(-0.5, 0.5, 0)]),
    new THREE.LineBasicMaterial({ color: '#ed4e22', transparent: true, opacity: 0.8 }),
  );
  cutSheet.add(edge);
  cutSheet.visible = false;
  scene.add(cutSheet);
}

const modelBox = new THREE.Box3();
function updateCutPlane() {
  if (!model) return;
  modelBox.setFromObject(model);
  const size = modelBox.getSize(new THREE.Vector3());
  const centre = modelBox.getCenter(new THREE.Vector3());
  const pad = 0.02;
  let at: number;
  if (cutAxis === 'h') {
    // Horizontal: the slider raises the plane from the bottom to the top; what is above it is cut away.
    at = modelBox.min.y - pad + (size.y + 2 * pad) * cutPos;
    cutPlane.normal.set(0, cutFlip ? 1 : -1, 0);
    cutSheet.position.set(centre.x, at + (cutFlip ? 0.01 : -0.01), centre.z);
    cutSheet.rotation.set(-Math.PI / 2, 0, 0);
    cutSheet.scale.set(size.x + 2, size.z + 2, 1);
  } else {
    // Vertical: the slider pushes the plane from the front of the rocket to the back; what is in front is cut away.
    at = modelBox.max.z + pad - (size.z + 2 * pad) * cutPos;
    cutPlane.normal.set(0, 0, cutFlip ? 1 : -1);
    cutSheet.position.set(centre.x, centre.y, at + (cutFlip ? 0.01 : -0.01));
    cutSheet.rotation.set(0, 0, 0);
    cutSheet.scale.set(size.x + 2, size.y + 2, 1);
  }
  cutPlane.constant = cutFlip ? -at : at;
}

function renderCutControls() {
  const b = $('#cut');
  b.setAttribute('aria-pressed', String(cutOn));
  b.classList.toggle('is-on', cutOn);
  $('#cut-panel').hidden = !cutOn;
  $('#cut-h').setAttribute('aria-pressed', String(cutAxis === 'h'));
  $('#cut-v').setAttribute('aria-pressed', String(cutAxis === 'v'));
  $('#cut-flip').setAttribute('aria-pressed', String(cutFlip));
  $<HTMLInputElement>('#cut-pos').value = String(cutPos);
}

// A horizontal cut is read from above: if the camera is nearly level, tilt it up so the slice shows.
function lookAtCut() {
  const offset = camera.position.clone().sub(controls.target);
  const elevation = Math.asin(THREE.MathUtils.clamp(offset.y / offset.length(), -1, 1));
  if (cutAxis === 'h' && Math.abs(elevation) < THREE.MathUtils.degToRad(25)) {
    const flat = offset.clone().setY(0).normalize();
    const tilt = THREE.MathUtils.degToRad(cutFlip ? -35 : 35);
    const dir = flat.multiplyScalar(Math.cos(tilt)).setY(Math.sin(tilt));
    flyTo(controls.target.clone(), controls.target.clone().add(dir.multiplyScalar(offset.length())));
  }
}

function setCut(on: boolean) {
  cutOn = on;
  if (on) updateCutPlane();
  renderer.clippingPlanes = on ? [cutPlane] : [];
  capUniform.value = on ? 1 : 0;
  cutSheet.visible = on;
  renderCutControls();
  if (on) lookAtCut();
}

function setCutAxis(axis: 'h' | 'v') {
  if (axis === cutAxis) return;
  cutAxis = axis;
  cutPos = 0.5;
  updateCutPlane();
  renderCutControls();
  lookAtCut();
}

$('#cut').addEventListener('click', () => setCut(!cutOn));
$('#cut-h').addEventListener('click', () => setCutAxis('h'));
$('#cut-v').addEventListener('click', () => setCutAxis('v'));
$('#cut-flip').addEventListener('click', () => {
  cutFlip = !cutFlip;
  updateCutPlane();
  renderCutControls();
});
$<HTMLInputElement>('#cut-pos').addEventListener('input', (e) => {
  cutPos = Number((e.target as HTMLInputElement).value);
  updateCutPlane();
});
// ---------- x-ray ----------

function setXray(on: boolean) {
  xray = on;
  const b = $('#xray');
  b.setAttribute('aria-pressed', String(on));
  b.classList.toggle('is-on', on);
  if (on && hovered && SHELLS.has(hovered.part.id)) hovered = null;
  paint();
}
$('#xray').addEventListener('click', () => setXray(!xray));

$('#unhide').addEventListener('click', () => {
  for (const id of [...hiddenParts]) setHidden(id, false);
  paint();
});

// ---------- measuring ----------

// Click two points on the model's surfaces to read the straight distance between them, in metres. The model is at
// real scale, so this measures NASA's geometry and the rebuilt shells as they are, not the published figures.
let measuring = false;
const measurePoints: THREE.Vector3[] = [];
const measureGroup = new THREE.Group();
const measureLabel = $('#measure-label');
const measureMat = new THREE.MeshBasicMaterial({ color: '#ffb46b', depthTest: false, transparent: true });
const measureDots = [0, 1].map(() => {
  const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), measureMat);
  dot.renderOrder = 10;
  dot.visible = false;
  measureGroup.add(dot);
  return dot;
});
const measureLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineBasicMaterial({ color: '#ffb46b', depthTest: false, transparent: true }));
measureLine.renderOrder = 10;
measureLine.visible = false;
measureGroup.add(measureLine);
scene.add(measureGroup);

function formatDistance(d: number) {
  const digits = d < 10 ? 2 : 1;
  return `${d.toLocaleString(lang === 'es' ? 'es-CL' : 'en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })} m`;
}

function renderMeasure() {
  measureDots.forEach((dot, i) => {
    dot.visible = i < measurePoints.length;
    if (dot.visible) dot.position.copy(measurePoints[i]);
  });
  measureLine.visible = measurePoints.length === 2;
  if (measureLine.visible) measureLine.geometry.setFromPoints(measurePoints);
  measureLabel.hidden = measurePoints.length < 2;
  if (measurePoints.length === 2) {
    const [a, b] = measurePoints;
    const rise = Math.abs(b.y - a.y);
    const across = Math.hypot(b.x - a.x, b.z - a.z);
    measureLabel.textContent = `${formatDistance(a.distanceTo(b))}  ·  ↕ ${formatDistance(rise)}  ↔ ${formatDistance(across)}`;
  }
  const hint = $('#measure-hint');
  hint.hidden = !measuring;
  hint.textContent = t(measurePoints.length === 2 ? 'measureAgain' : measurePoints.length === 1 ? 'measureSecond' : 'measureFirst');
}

function clearMeasure() {
  measurePoints.length = 0;
  renderMeasure();
}

function addMeasurePoint(point: THREE.Vector3) {
  if (measurePoints.length === 2) measurePoints.length = 0;
  measurePoints.push(point.clone());
  renderMeasure();
}

function setMeasuring(on: boolean) {
  measuring = on;
  const b = $('#measure');
  b.setAttribute('aria-pressed', String(on));
  b.classList.toggle('is-on', on);
  canvas.classList.toggle('is-measuring', on);
  if (!on) measurePoints.length = 0;
  renderMeasure();
}
$('#measure').addEventListener('click', () => setMeasuring(!measuring));

// Keep the dots a few pixels wide at any zoom, and the label over the middle of the line.
const labelAt = new THREE.Vector3();
function updateMeasureView() {
  if (!measurePoints.length) return;
  for (const dot of measureDots) if (dot.visible) dot.scale.setScalar(camera.position.distanceTo(dot.position) * 0.004);
  if (measurePoints.length === 2) {
    labelAt.addVectors(measurePoints[0], measurePoints[1]).multiplyScalar(0.5).project(camera);
    const behind = labelAt.z > 1;
    measureLabel.style.visibility = behind ? 'hidden' : '';
    measureLabel.style.transform = `translate(-50%, -150%) translate(${((labelAt.x + 1) / 2) * innerWidth}px, ${((1 - labelAt.y) / 2) * innerHeight}px)`;
  }
}

// ---------- a link to this view ----------

// "Link" copies a URL that brings back the camera, the pull-apart, the cut, x-ray and the hidden parts; the picked
// part stays in the hash as before (#id or #id.n).
const round = (n: number) => String(Math.round(n * 100) / 100);
function linkUrl() {
  const q = new URLSearchParams();
  q.set('v', [...controls.target.toArray(), ...camera.position.toArray()].map(round).join(','));
  if (explode > 0) q.set('a', round(explode));
  if (cutOn) q.set('cut', [cutAxis, cutPos.toFixed(3), cutFlip ? 1 : 0].join(','));
  if (xray) q.set('x', '1');
  if (hiddenParts.size) q.set('hide', [...hiddenParts].join(','));
  const hash = selected ? `#${selected.part.id}${selected.inst ? `.${selected.inst + 1}` : ''}` : '';
  return `${location.origin}${location.pathname}?${q.toString().replace(/%2C/g, ',')}${hash}`;
}

/** Restore a view from the link's query. Returns false when the URL carries no view. */
function applyLinkState() {
  const q = new URLSearchParams(location.search);
  const v = (q.get('v') ?? '').split(',').map(Number);
  if (v.length !== 6 || v.some((n) => !Number.isFinite(n))) return false;
  const a = THREE.MathUtils.clamp(Number(q.get('a') ?? 0) || 0, 0, 1);
  if (a > 0) {
    explode = a;
    slider.value = String(a);
    applyExplode();
  }
  for (const id of (q.get('hide') ?? '').split(',')) if (byPart.has(id)) setHidden(id, true);
  if (q.get('x') === '1') setXray(true);
  const [axis, pos, flip] = (q.get('cut') ?? '').split(',');
  if (axis === 'h' || axis === 'v') {
    cutAxis = axis;
    cutPos = THREE.MathUtils.clamp(Number(pos) || 0.5, 0, 1);
    cutFlip = flip === '1';
    setCut(true);
  }
  const m = /^#([\w-]+)(?:\.(\d+))?$/.exec(location.hash);
  const parts = m ? byPart.get(m[1]) : undefined;
  if (parts) select(parts[Math.min(parts.length - 1, Math.max(0, Number(m![2] ?? 1) - 1))]);
  tween = null;
  controls.target.set(v[0], v[1], v[2]);
  camera.position.set(v[3], v[4], v[5]);
  paint();
  return true;
}

let linkTimer = 0;
$('#link').addEventListener('click', async () => {
  const url = linkUrl();
  const b = $('#link');
  try {
    await navigator.clipboard.writeText(url);
    b.textContent = t('linkCopied');
  } catch {
    history.replaceState(null, '', url);
    b.textContent = t('linkInBar');
  }
  clearTimeout(linkTimer);
  linkTimer = window.setTimeout(() => (b.textContent = t('link')), 1800);
});

// ---------- the list of parts ----------

const list = $('#parts-list');
const search = $<HTMLInputElement>('#parts-search');
const panel = $('#parts');

function renderList() {
  $('#parts-open').textContent = fill(t('parts'), { n: PARTS.length });
  const groups = Object.keys(GROUPS) as Group[];
  list.replaceChildren(
    ...groups.map((g) => {
      const section = document.createElement('li');
      const head = document.createElement('p');
      head.className = 'eyebrow';
      head.textContent = GROUPS[g][lang];
      const ol = document.createElement('ol');
      const subs = new Map((SUBGROUPS[g] ?? []).map((s) => [s.start, s.name]));
      for (const part of PARTS.filter((p) => p.group === g)) {
        const sub = subs.get(part.id);
        if (sub) {
          const h = document.createElement('li');
          h.className = 'eyebrow sub';
          h.setAttribute('role', 'presentation');
          h.textContent = sub[lang];
          ol.append(h);
        }
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.part = part.id;
        if (selected?.part === part) b.setAttribute('aria-current', 'true');
        const n = byPart.get(part.id)?.length ?? 1;
        b.innerHTML = `<span class="mono">${String(partIndex(part) + 1).padStart(2, '0')}</span><span></span>${n > 1 ? `<span class="mono count">×${n}</span>` : ''}`;
        b.children[1].textContent = part.name[lang];
        b.title = hiddenParts.has(part.id) ? t('hiddenMark') : '';
        li.append(b);
        ol.append(li);
      }
      section.append(head, ol);
      return section;
    }),
  );
  search.placeholder = t('search');
  search.setAttribute('aria-label', t('search'));
  filterList();
  renderUnhide();
}

// Search: keep the parts whose name (in either language) or id holds every word typed, ignoring case and accents.
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function filterList() {
  const words = fold(search.value).split(/\s+/).filter(Boolean);
  for (const section of list.children) {
    let shown = 0;
    let sub: HTMLElement | null = null;
    let subShown = 0;
    const closeSub = () => { if (sub) sub.hidden = subShown === 0; };
    for (const li of section.querySelectorAll<HTMLElement>('ol > li')) {
      const b = li.querySelector<HTMLButtonElement>('button[data-part]');
      if (!b) { closeSub(); sub = li; subShown = 0; continue; }
      const part = PART_BY_ID.get(b.dataset.part!)!;
      const text = fold(`${part.name.en} ${part.name.es} ${part.id}`);
      const hit = words.every((w) => text.includes(w));
      li.hidden = !hit;
      if (hit) { shown++; subShown++; }
    }
    closeSub();
    (section as HTMLElement).hidden = shown === 0;
  }
}
search.addEventListener('input', filterList);

list.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-part]');
  if (!b || !byPart.has(b.dataset.part!)) return;
  select(byPart.get(b.dataset.part!)![0], true);
  if (matchMedia('(max-width: 720px)').matches) panel.hidden = true;
});
$('#parts-open').addEventListener('click', () => {
  panel.hidden = !panel.hidden;
  $('#parts-open').setAttribute('aria-expanded', String(!panel.hidden));
});
$('#parts-close').addEventListener('click', () => {
  panel.hidden = true;
  $('#parts-open').setAttribute('aria-expanded', 'false');
});

// ---------- pulling apart ----------

const slider = $<HTMLInputElement>('#explode');
slider.addEventListener('input', () => {
  const before = explode;
  explode = Number(slider.value);
  applyExplode();
  if (cutOn) updateCutPlane();
  if (measurePoints.length) clearMeasure();
  // Keep the camera on the same spot of the rocket as it grows.
  const shift = new THREE.Vector3(0, (explode - before) * 12, 0);
  if (!selected) {
    controls.target.add(shift);
    camera.position.add(shift);
  }
});

// ---------- picking ----------

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const tip = $('#tip');

function pickHit(x: number, y: number): THREE.Intersection | null {
  if (!pieces.length) return null;
  pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const targets = isolated && selected
    ? byPart.get(selected.part.id)!.map((p) => p.mesh)
    : pieces.filter((p) => p.mesh.visible && !(xray && SHELLS.has(p.part.id))).map((p) => p.mesh);
  return raycaster.intersectObjects(targets, false).find((h) => !cutOn || cutPlane.distanceToPoint(h.point) >= 0) ?? null;
}

function pick(x: number, y: number): Piece | null {
  const hit = pickHit(x, y);
  return hit ? pieces.find((p) => p.mesh === hit.object) ?? null : null;
}

let down: { x: number; y: number } | null = null;
let hoverQueued = false;
let lastMove = { x: 0, y: 0 };

canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved > 6) return;
  if (measuring) {
    const hit = pickHit(e.clientX, e.clientY);
    if (hit) addMeasurePoint(hit.point);
    return;
  }
  const piece = pick(e.clientX, e.clientY);
  if (piece) select(piece);
  else if (selected && !isolated) select(null);
});
canvas.addEventListener('dblclick', (e) => {
  if (measuring) return;
  const piece = pick(e.clientX, e.clientY);
  if (piece) select(piece, true);
});
canvas.addEventListener('pointermove', (e) => {
  if (coarse || e.buttons) return;
  lastMove = { x: e.clientX, y: e.clientY };
  if (hoverQueued) return;
  hoverQueued = true;
  requestAnimationFrame(() => {
    hoverQueued = false;
    const piece = pick(lastMove.x, lastMove.y);
    if (piece !== hovered) {
      hovered = piece;
      paint();
    }
    canvas.style.cursor = piece ? 'pointer' : '';
    tip.hidden = !piece;
    if (piece) {
      tip.textContent = piece.part.name[lang];
      tip.style.transform = `translate(${lastMove.x + 14}px, ${lastMove.y + 14}px)`;
    }
  });
});
canvas.addEventListener('pointerleave', () => {
  hovered = null;
  tip.hidden = true;
  paint();
});

addEventListener('keydown', (e) => {
  if (e.target instanceof Element && e.target.closest('input, dialog[open]')) return;
  if (e.key === 'Escape') {
    if (measuring) setMeasuring(false);
    else if (!panel.hidden) {
      panel.hidden = true;
      $('#parts-open').setAttribute('aria-expanded', 'false');
    } else select(null);
  } else if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    hideSelected();
  } else if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    setCut(!cutOn);
  } else if ((e.key === 'x' || e.key === 'X') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    setXray(!xray);
  } else if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    setMeasuring(!measuring);
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    step(1);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    step(-1);
  }
});

$('#home').addEventListener('click', () => {
  const home = homeView();
  flyTo(home.target, home.position);
});

// ---------- language and about ----------

function applyLanguage() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as StringKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel as StringKey));
  for (const el of document.querySelectorAll<HTMLElement>('[data-lang]')) el.hidden = el.dataset.lang !== lang;
  $('#language').textContent = t('language');
  $('#cut').title = t('cutTip');
  $('#xray').title = t('xrayTip');
  $('#link').title = t('linkTip');
  $('#measure').title = t('measureTip');
  renderMeasure();
  renderCard();
  renderList();
}
$('#language').addEventListener('click', () => {
  lang = lang === 'en' ? 'es' : 'en';
  applyLanguage();
});
const about = $<HTMLDialogElement>('#about');
$('#about-open').addEventListener('click', () => about.showModal());
$('#about-close').addEventListener('click', () => about.close());
about.addEventListener('click', (e) => {
  if (e.target === about) about.close();
});
applyLanguage();

// ---------- frame loop ----------

renderer.setAnimationLoop(() => {
  if (tween) {
    const k = Math.min(1, (performance.now() - tween.t0) / tween.ms);
    const s = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    controls.target.lerpVectors(tween.fromT, tween.toT, s);
    camera.position.lerpVectors(tween.fromP, tween.toP, s);
    if (k === 1) tween = null;
  }
  controls.update();
  updateMeasureView();
  if (cutOn) {
    const d = camera.position.distanceTo(controls.target);
    bandUniform.value = THREE.MathUtils.clamp(d * 0.006, 0.05, 0.8);
  }
  composer.render();
});
