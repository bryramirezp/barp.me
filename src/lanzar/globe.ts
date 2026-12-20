// The Earth near home: the planet engine of Bateleur's Atlas. MapLibre GL in globe projection over OpenFreeMap's
// OpenStreetMap tiles, Mapterhorn's elevation for shaded relief and real 3D ground close in, the same blue atmosphere
// and deep-space colour. The rocket, its trail and the predicted path are a three.js custom layer drawn inside MapLibre.
//
// Everything in the layer is placed in one local frame, anchored at the rocket (or at the map's centre before launch):
// MapLibre's getMatrixForModel gives that frame (x east, y up, z south, metres) and its main matrix the projection, both
// in double precision, so a 100 m rocket stands on its pad without jitter. MapLibre's globe depth does not match a custom
// layer's, so what lies behind the planet is worked out from the eye, and lines are screen-space ribbons.
//
// MapLibre puts latitude, longitude and height on a sphere of radius 6,371,008.8 m; the physics is on WGS84. Points go
// through geodetic coordinates so the rocket sits where the map says the pad is.

import maplibregl, { type CustomLayerInterface, type CustomRenderMethodInput, type GeoJSONSource, type Map as MlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';
import { addTerrain, syncTerrain } from './terrain.ts';
import { buildRocket, plumeTexture, type Frame } from './view.ts';
import type { Rocket } from './rockets.ts';
import { fieldLine } from './radiation.ts';
import type { V3 } from '../vuelo/vec.ts';

export type GlobeMode = 'setup' | 'rocket' | 'earth';

export interface SitePoint {
  lat: number;
  lon: number;
  on: boolean;
  name: string;
}

const RG = 6371008.8;
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F);
const DEG = Math.PI / 180;
const SPACE = 'rgb(6, 7, 14)';
// OpenFreeMap: free OpenStreetMap vector tiles without a key; its sources carry the required attribution.
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
// Bateleur's sky near the ground; it darkens towards space as the rocket climbs.
const SKY_LOW = [36, 92, 223], HORIZON_LOW = [186, 210, 235];
const SKY_HIGH = [6, 7, 14], HORIZON_HIGH = [70, 110, 190];
const MARKER_PX = 14;

interface Geo {
  lat: number; // deg
  lon: number; // deg
  alt: number; // m
}

/** Geodetic coordinates of an Earth-fixed point (Bowring, one iteration). */
function geoOfFixed(x: number, y: number, z: number): Geo {
  const r = Math.hypot(x, y);
  const b = A * (1 - F);
  const ep2 = (A * A - b * b) / (b * b);
  const beta = Math.atan2(A * z, b * r);
  const lat = Math.atan2(z + ep2 * b * Math.sin(beta) ** 3, r - E2 * A * Math.cos(beta) ** 3);
  const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  const cl = Math.cos(lat);
  const alt = Math.abs(cl) > 1e-9 ? r / cl - N : Math.abs(z) - b;
  return { lat: lat / DEG, lon: Math.atan2(y, x) / DEG, alt };
}

/** Inertial → Earth-fixed, the Earth turned by `spin`. */
function fixedOf(p: V3, spin: number): V3 {
  const c = Math.cos(spin), s = Math.sin(spin);
  return [c * p[0] + s * p[1], -s * p[0] + c * p[1], p[2]];
}
const geoOf = (p: V3, spin: number) => {
  const q = fixedOf(p, spin);
  return geoOfFixed(q[0], q[1], q[2]);
};

/** MapLibre's globe space in metres: north +y, longitude 0 on +z, 90° E on +x. */
function globeOf(g: Geo, out: number[] | Float64Array, i: number) {
  const la = g.lat * DEG, lo = g.lon * DEG;
  const k = RG + g.alt;
  out[i] = k * Math.cos(la) * Math.sin(lo);
  out[i + 1] = k * Math.sin(la);
  out[i + 2] = k * Math.cos(la) * Math.cos(lo);
}
/** An Earth-fixed direction (x to 0°, y to 90° E, z north) in globe axes. */
const globeDir = (v: V3): V3 => [v[1], v[2], v[0]];

/** The local frame getMatrixForModel builds at a place: x east, y up, z south. */
class Anchor {
  g: Geo;
  a: number[] = [0, 0, 0];
  e: V3;
  u: V3;
  n: V3;
  constructor(g: Geo) {
    this.g = g;
    const la = g.lat * DEG, lo = g.lon * DEG;
    const cl = Math.cos(la), sl = Math.sin(la), co = Math.cos(lo), so = Math.sin(lo);
    this.u = [cl * so, sl, cl * co];
    this.e = [co, 0, -so];
    this.n = [-sl * so, cl, -sl * co];
    globeOf(g, this.a, 0);
  }
  /** Globe-space metres → local metres. */
  point(src: ArrayLike<number>, i: number, out: number[], j: number) {
    const dx = src[i] - this.a[0], dy = src[i + 1] - this.a[1], dz = src[i + 2] - this.a[2];
    out[j] = dx * this.e[0] + dy * this.e[1] + dz * this.e[2];
    out[j + 1] = dx * this.u[0] + dy * this.u[1] + dz * this.u[2];
    out[j + 2] = -(dx * this.n[0] + dy * this.n[1] + dz * this.n[2]);
  }
  dir(v: V3): THREE.Vector3 {
    return new THREE.Vector3(
      v[0] * this.e[0] + v[1] * this.e[1] + v[2] * this.e[2],
      v[0] * this.u[0] + v[1] * this.u[1] + v[2] * this.u[2],
      -(v[0] * this.n[0] + v[1] * this.n[1] + v[2] * this.n[2]),
    );
  }
}

const RIBBON_VS = `attribute vec4 clipPos; attribute float along; varying float vAlong;
void main() { vAlong = along; gl_Position = clipPos; }`;
const RIBBON_FS = `uniform vec3 color; uniform float opacity; uniform float dash; varying float vAlong;
void main() { if (dash > 0.0 && mod(vAlong, dash * 2.0) > dash) discard; gl_FragColor = vec4(color, opacity); }`;

/** A polyline drawn as a ribbon a fixed number of pixels wide, written straight in clip space. */
class Ribbon {
  mesh: THREE.Mesh;
  width: number;
  constructor(color: string, opacity: number, width: number, dash: number) {
    const c = new THREE.Color(color).convertLinearToSRGB(); // the raw shader writes sRGB as is
    this.width = width;
    this.mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        uniforms: { color: { value: new THREE.Vector3(c.r, c.g, c.b) }, opacity: { value: opacity }, dash: { value: dash } },
        vertexShader: RIBBON_VS,
        fragmentShader: RIBBON_FS,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** clip: x, y, z, w per point; seen: whether each point is in sight; along: screen distance in px. */
  build(clip: Float64Array, seen: Uint8Array, along: Float64Array, n: number, size: THREE.Vector2, dpr: number) {
    const out: number[] = [];
    const dist: number[] = [];
    const index: number[] = [];
    const hw = size.x / 2, hh = size.y / 2;
    const half = (this.width * dpr) / 2;
    for (let i = 0; i + 1 < n; i++) {
      if (!seen[i] || !seen[i + 1]) continue;
      const a = i * 4, b = a + 4;
      const wa = clip[a + 3], wb = clip[b + 3];
      if (wa <= 0 || wb <= 0) continue;
      const dx = (clip[b] / wb - clip[a] / wa) * hw, dy = (clip[b + 1] / wb - clip[a + 1] / wa) * hh;
      const len = Math.hypot(dx, dy) || 1;
      const ox = (-dy / len) * (half / hw), oy = (dx / len) * (half / hh);
      const v = out.length / 4;
      for (const [k, sg] of [[a, 1], [a, -1], [b, 1], [b, -1]] as const) {
        const w = clip[k + 3];
        out.push(clip[k] + ox * sg * w, clip[k + 1] + oy * sg * w, 0, w);
        dist.push(along[k / 4]);
      }
      index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    const g = this.mesh.geometry;
    g.setAttribute('clipPos', new THREE.Float32BufferAttribute(out, 4));
    g.setAttribute('along', new THREE.Float32BufferAttribute(dist, 1));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((out.length / 4) * 3), 3));
    g.setIndex(index);
    this.mesh.visible = index.length > 0;
  }
}

/** A polyline in globe-space metres with its casing and line. */
class Track {
  pts: Float64Array;
  n = 0;
  casing: Ribbon;
  line: Ribbon;
  hasCasing: boolean;
  constructor(max: number, color: string, dash: number, width = 2.5, opacity = 1, casing = true) {
    this.pts = new Float64Array(max * 3);
    this.hasCasing = casing;
    this.casing = new Ribbon('#05070d', 0.55, width + 3, dash);
    this.line = new Ribbon(color, opacity, width, dash);
    this.casing.mesh.renderOrder = 1;
    this.line.mesh.renderOrder = 2;
  }
}

class Layer implements CustomLayerInterface {
  id = 'lanzar';
  type = 'custom' as const;
  renderingMode = '3d' as const;
  renderer: THREE.WebGLRenderer | null = null;
  draw: (args: CustomRenderMethodInput) => void;
  constructor(draw: (args: CustomRenderMethodInput) => void) {
    this.draw = draw;
  }
  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
    this.renderer.autoClear = false;
  }
  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    this.draw(args);
  }
}

export class Globe {
  map: MlMap;
  ready: Promise<void>;
  mode: GlobeMode = 'setup';
  rocketVisible = false;
  /** Pixels at the bottom of the view covered by the controls; the chase view centres the rocket above them. */
  insetBottom = 0;
  onPick: ((lat: number, lon: number) => void) | null = null;
  /** A click (not a drag) on the rocket or its dot. */
  onRocketClick: (() => void) | null = null;
  /** Where the rocket was drawn last frame, CSS px in the container: base, nose and half its width. */
  private onScreen: { ax: number; ay: number; bx: number; by: number; r: number } | null = null;

  private container: HTMLElement;
  private layer: Layer;
  private lines = new THREE.Scene();
  private craft = new THREE.Scene();
  private camera = new THREE.Camera();
  private rocket = new THREE.Group();
  private model = new THREE.Group();
  private plume: THREE.Mesh;
  private marker: THREE.Mesh;
  private sun = new THREE.DirectionalLight('#fff4e6', 2.4);
  private ambient = new THREE.AmbientLight('#c9d4e4', 0.55);
  private length = 100; // m, the vehicle as built
  private radius = 4;
  private trail = new Track(6000, '#ffffff', 0);
  private pred = new Track(3000, '#ff6a3d', 7);
  /** The Van Allen belts as field lines, Earth-fixed: the inner (protons) warm, the outer (electrons) cool. */
  private belts: Track[] = [];
  private predEci: V3[] = [];
  private frame: Frame | null = null;
  private ground = 0; // terrain height under the pad, m
  private framed = false;
  private flying = false;
  private follow = true;
  private bias = 0; // the player's zoom on top of the chase distance
  private bearing = 0;
  private pitch = 74;
  private skyStep = -1;
  private sitesKey = '';
  private loaded = false;
  private size = new THREE.Vector2();

  constructor(container: HTMLElement) {
    this.container = container;
    container.style.background = SPACE;
    this.map = new maplibregl.Map({
      container,
      style: STYLE,
      center: [-80.6, 28.6],
      zoom: 1.6,
      minZoom: -1,
      maxZoom: 21,
      maxPitch: 85,
      centerClampedToGround: false,
      attributionControl: false,
      pixelRatio: Math.min(devicePixelRatio, 2),
    });
    this.map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
    this.map.keyboard.disable(); // the game owns the keys
    this.map.doubleClickZoom.disable();

    this.layer = new Layer((args) => this.draw(args));
    this.ready = new Promise((resolve) => {
      this.map.on('style.load', () => {
        this.map.setProjection({ type: 'globe' });
        this.loaded = true;
        this.setSky(0);
        addTerrain(this.map);
        this.map.addSource('lanzar-sites', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        this.map.addLayer({
          id: 'lanzar-sites',
          type: 'circle',
          source: 'lanzar-sites',
          paint: {
            'circle-radius': ['case', ['get', 'on'], 6, 4.5],
            'circle-color': ['case', ['get', 'on'], '#ff6a3d', '#f4f6f9'],
            'circle-stroke-color': '#05070d',
            'circle-stroke-width': 1.5,
            'circle-pitch-alignment': 'map',
          },
        });
        this.map.addLayer({
          id: 'lanzar-site-name',
          type: 'symbol',
          source: 'lanzar-sites',
          filter: ['get', 'on'],
          layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-allow-overlap': true },
          paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(5, 7, 13, 0.92)', 'text-halo-width': 1.6 },
        });
        this.map.addLayer(this.layer);
        resolve();
      });
      // The credits start folded, as an (i) the reader can open.
      this.map.once('load', () => {
        container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      });
    });
    this.map.on('zoomend', () => syncTerrain(this.map));
    this.map.on('moveend', () => (this.flying = false));
    this.map.on('move', () => this.nearPlane());
    this.map.on('click', (e) => {
      if (this.mode === 'setup') this.onPick?.(e.lngLat.lat, e.lngLat.lng);
    });
    for (const type of ['mousedown', 'touchstart', 'wheel'] as const) this.map.on(type, () => {
      if (this.mode === 'earth') this.follow = false;
    });

    // The chase camera: drag turns around the rocket, the wheel brings it closer or further.
    let drag: { x: number; y: number } | null = null;
    let press: { x: number; y: number } | null = null;
    container.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      press = { x: e.clientX, y: e.clientY };
      if (this.mode !== 'rocket') return;
      drag = { x: e.clientX, y: e.clientY };
      container.setPointerCapture(e.pointerId);
    });
    container.addEventListener('pointerup', (e) => {
      const p = press;
      press = null;
      if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) return;
      if (this.hitsRocket(e.clientX, e.clientY)) this.onRocketClick?.();
    });
    container.addEventListener('pointermove', (e) => {
      if (!drag) {
        container.classList.toggle('is-pointing', e.pointerType === 'mouse' && this.hitsRocket(e.clientX, e.clientY));
        return;
      }
      this.bearing -= (e.clientX - drag.x) * 0.3;
      this.pitch = Math.max(5, Math.min(80, this.pitch - (e.clientY - drag.y) * 0.25));
      drag = { x: e.clientX, y: e.clientY };
    });
    const end = () => (drag = null);
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);
    container.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'rocket') return;
        e.preventDefault();
        this.bias = Math.max(-9, Math.min(this.maxBias(), this.bias - e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022)));
      },
      { passive: false },
    );

    // The vehicle and its plume, lit by the Sun.
    this.rocket.add(this.model);
    this.plume = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1, 1, 32, 1, true).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ map: plumeTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.plume.renderOrder = 5;
    this.rocket.add(this.plume);
    this.craft.add(this.rocket, this.sun, this.sun.target, this.ambient);

    // The vehicle far away: an accent dot with a dark ring.
    const g = new THREE.BufferGeometry();
    g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setAttribute('clipPos', new THREE.Float32BufferAttribute(new Float32Array(16), 4));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    this.marker = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        vertexShader: 'attribute vec4 clipPos; attribute vec2 corner; varying vec2 vC; void main() { vC = corner; gl_Position = clipPos; }',
        fragmentShader: `varying vec2 vC;
          void main() {
            float r = length(vC);
            if (r > 1.0) discard;
            gl_FragColor = r > 0.62 ? vec4(0.02, 0.027, 0.05, 1.0) : vec4(1.0, 0.416, 0.239, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.marker.frustumCulled = false;
    this.marker.visible = false;
    this.lines.add(this.trail.casing.mesh, this.trail.line.mesh, this.pred.casing.mesh, this.pred.line.mesh, this.marker);
    for (const [L, color] of [[1.5, '#ffa347'], [4.5, '#6cc6ff']] as const) {
      for (let k = 0; k < 12; k++) {
        const pts = fieldLine(L, k * 30);
        const b = new Track(pts.length, color, 0, 1.5, 0.45, false);
        pts.forEach((p, i) => globeOf(geoOfFixed(p[0], p[1], p[2]), b.pts, i * 3));
        b.n = pts.length;
        this.belts.push(b);
        this.lines.add(b.line.mesh);
      }
    }

    new ResizeObserver(() => this.map.resize()).observe(container);
  }

  resize() {
    this.map.resize();
  }

  /** A camera flight is under way: the follow waits for it, but never longer than it should take (a page in the
   * background can hold back the event that ends it). */
  private fly(ms: number) {
    this.flying = true;
    clearTimeout(this.flyTimer);
    this.flyTimer = window.setTimeout(() => (this.flying = false), ms + 400);
  }
  private flyTimer = 0;

  /** Whether a screen point (client px) is on the rocket as drawn, with a margin a finger can hit. */
  private hitsRocket(clientX: number, clientY: number) {
    const o = this.onScreen;
    if (!o || this.mode === 'setup' || !this.rocketVisible) return false;
    const box = this.container.getBoundingClientRect();
    const x = clientX - box.left, y = clientY - box.top;
    const dx = o.bx - o.ax, dy = o.by - o.ay;
    const k = Math.max(0, Math.min(1, ((x - o.ax) * dx + (y - o.ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - (o.ax + k * dx), y - (o.ay + k * dy)) <= Math.max(16, o.r);
  }

  setRocket(rocket: Rocket, stage: number, shroud: boolean) {
    for (const c of [...this.model.children]) this.model.remove(c);
    const b = buildRocket(rocket, stage, shroud);
    for (const c of [...b.group.children]) this.model.add(c);
    this.model.scale.setScalar(1000); // built in kilometres
    this.model.traverse((o) => (o.frustumCulled = false));
    this.plume.frustumCulled = false;
    this.length = b.length * 1000;
    this.radius = b.radius * 1000;
  }

  setSites(list: SitePoint[]) {
    const key = JSON.stringify(list);
    if (key === this.sitesKey) return;
    this.sitesKey = key;
    this.ready.then(() =>
      (this.map.getSource('lanzar-sites') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: list.map((s) => ({ type: 'Feature', properties: { on: s.on, name: s.name }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })),
      }),
    );
  }

  clearTrail() {
    this.trail.n = 0;
  }

  /** The trail stays where it was flown over the ground. */
  pushTrail(p: V3, spin: number) {
    const t = this.trail;
    const g = geoOf(p, spin);
    const tmp = [0, 0, 0];
    globeOf(g, tmp, 0);
    if (t.n > 0) {
      const i = (t.n - 1) * 3;
      if (Math.hypot(tmp[0] - t.pts[i], tmp[1] - t.pts[i + 1], tmp[2] - t.pts[i + 2]) < 20) return;
    }
    if (t.n * 3 >= t.pts.length) {
      // Full: keep every other point.
      let k = 0;
      for (let i = 0; i < t.n; i += 2, k++) t.pts.copyWithin(k * 3, i * 3, i * 3 + 3);
      t.n = k;
    }
    t.pts.set(tmp, t.n * 3);
    t.n++;
  }

  /** The predicted path, inertial: drawn as it stands now, so a closed orbit stays closed while the Earth turns. */
  setPrediction(points: V3[]) {
    this.predEci = points.slice(0, 3000);
  }

  setMode(mode: GlobeMode) {
    if (mode === this.mode && this.framed) return;
    this.mode = mode;
    this.framed = false;
    const m = this.map;
    const free = mode !== 'rocket';
    for (const h of [m.dragPan, m.scrollZoom, m.dragRotate, m.touchZoomRotate, m.touchPitch]) {
      if (free) h.enable();
      else h.disable();
    }
    this.container.style.cursor = free ? '' : 'grab';
    if (mode !== 'rocket') {
      this.setSky(0);
      if (this.loaded) m.setPadding({ top: 0, left: 0, right: 0, bottom: 0 });
    }
  }

  /** Flies the setup globe to a place. */
  lookAt(lat: number, lon: number) {
    if (this.mode !== 'setup') return;
    this.framed = true;
    this.fly(1100);
    this.map.flyTo({ center: [lon, lat], zoom: Math.max(2.2, Math.min(this.map.getZoom(), 3.4)), pitch: 0, bearing: 0, duration: 1100 });
  }

  /** Called every animation frame with the state to show. */
  render(f: Frame) {
    this.frame = f;
    const m = this.map;
    if (!this.loaded) return;
    if (this.mode === 'setup') {
      m.triggerRepaint();
      return;
    }
    const base = geoOf(f.r, f.spin);
    if (base.alt < 5000) {
      const h = m.getTerrain() ? m.queryTerrainElevation([base.lon, base.lat]) : null;
      if (h != null) this.ground = h;
    }
    const h = m.getContainer().clientHeight || 600;
    const camPx = (0.5 * h) / Math.tan((m.getVerticalFieldOfView() * DEG) / 2);
    const lat = base.lat * DEG;

    if (this.mode === 'rocket') {
      // A free camera: placed behind and above the rocket, looking at it, so it stays in the middle of the screen.
      // MapLibre puts the map's centre where that line of sight meets the ground.
      const alt = Math.max(0, base.alt);
      // Always the real size against the ground: higher up the camera backs off to show the Earth, and the wheel
      // brings it back in. When the rocket is a speck, a dot marks it.
      const dist = Math.max(NEAREST * this.length, (2.6 * this.length + 0.3 * alt) * 2 ** -this.bias);
      const half = this.length * 0.5;
      const mid = geoOf([f.r[0] + f.dir[0] * half, f.r[1] + f.dir[1] * half, f.r[2] + f.dir[2] * half], f.spin);
      const step = Math.round(Math.min(1, alt / 70_000) * 20);
      if (step !== this.skyStep) this.setSky(step / 20);
      if (!this.framed) {
        // Travel to the right: the camera looks across the flight plane.
        const across = globeDir(fixedOf(unit(cross(f.n0, f.r)), f.spin));
        const d = new Anchor(base).dir(across);
        this.bearing = Math.atan2(d.x, -d.z) / DEG - 90;
        this.pitch = 70;
        this.bias = 0;
      }
      if (m.getPadding().bottom !== this.insetBottom) m.setPadding({ top: 0, left: 0, right: 0, bottom: this.insetBottom });
      const options = chase(mid, this.ground, dist, this.bearing, this.pitch, camPx);
      if (!this.framed) {
        this.framed = true;
        this.fly(2600);
        m.flyTo({ ...options, duration: 2600 });
      } else if (!this.flying) m.jumpTo(options);
      this.nearPlane();
    } else {
      const ground: [number, number] = [base.lon, base.lat];
      if (!this.framed) {
        const reach = 1 + Math.max(0, base.alt) / RG;
        const zoom = Math.max(-0.8, Math.min(3, Math.log2((2 * Math.PI * h * 0.5) / (512 * reach * 1.35))));
        this.framed = true;
        this.fly(1800);
        this.follow = true;
        m.flyTo({ center: ground, elevation: 0, zoom, pitch: 0, bearing: 0, duration: 1800 });
      } else if (this.follow && !this.flying) m.jumpTo({ center: ground });
    }
    syncTerrain(m);
    m.triggerRepaint();
  }

  /**
   * MapLibre's globe puts the near clipping plane at a fixed 0.5 px. With the camera a few hundred kilometres off
   * the ground, as in orbit, that is hundreds of metres out: a rocket the wheel has brought closer vanishes. The
   * chase camera pulls it in (the globe works out its own depth, so only the rocket's layer feels the change).
   */
  private nearPlane() {
    const tr = this.map.transform as unknown as {
      worldSize: number;
      center: { lat: number };
      cameraToCenterDistance: number;
      autoCalculateNearFarZ: boolean;
      overrideNearFarZ(near: number, far: number): void;
      clearNearFarZOverride(): void;
    };
    if (this.mode !== 'rocket') {
      if (!tr.autoCalculateNearFarZ) tr.clearNearFarZOverride();
      return;
    }
    const radius = tr.worldSize / (2 * Math.PI) / Math.cos(tr.center.lat * DEG);
    tr.overrideNearFarZ(0.02, tr.cameraToCenterDistance + 2 * radius);
  }

  /** As close as the wheel goes: the rocket fills the screen, at any height. */
  private maxBias() {
    const f = this.frame;
    const alt = f ? Math.max(0, geoOf(f.r, f.spin).alt) : 0;
    return Math.max(0, Math.log2((2.6 * this.length + 0.3 * alt) / (NEAREST * this.length)));
  }

  private setSky(k: number) {
    if (!this.loaded) return;
    this.skyStep = Math.round(k * 20);
    const mix = (a: number[], b: number[]) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(', ')})`;
    this.map.setSky({
      'sky-color': mix(SKY_LOW, SKY_HIGH),
      'horizon-color': mix(HORIZON_LOW, HORIZON_HIGH),
      'fog-color': mix(HORIZON_LOW, HORIZON_HIGH),
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0],
    } as unknown as maplibregl.SkySpecification);
  }

  // ---------- drawing, inside MapLibre's frame ----------

  private draw(args: CustomRenderMethodInput) {
    const renderer = this.layer.renderer;
    if (!renderer) return;
    const f = this.frame;
    const showRocket = this.rocketVisible && !!f && this.mode !== 'setup';
    const base = f && showRocket ? geoOf(f.r, f.spin) : null;
    const c = this.map.getCenter();
    const anchor = new Anchor(base ? { lat: base.lat, lon: base.lon, alt: base.alt + this.ground } : { lat: c.lat, lon: c.lng, alt: 0 });

    const main = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
    const model = new THREE.Matrix4().fromArray(this.map.transform.getMatrixForModel([anchor.g.lon, anchor.g.lat], anchor.g.alt) as unknown as number[]);
    const M = main.multiply(model);
    const e = M.elements;
    const eye = eyeOf(e);
    const earth = [0, -(RG + anchor.g.alt), 0];
    renderer.getDrawingBufferSize(this.size);
    const dpr = Math.min(devicePixelRatio, 2);

    // The belts: from the Earth view, and from the rocket once it is up among them.
    const beltsOn = this.mode === 'earth' || (this.mode === 'rocket' && !!base && base.alt > 1_500_000);
    for (const b of this.belts) {
      if (beltsOn) this.drawTrack(b, b.pts, b.n, anchor, e, eye, earth, dpr);
      else b.line.mesh.visible = false;
    }

    // Trail and prediction.
    this.drawTrack(this.trail, this.trail.pts, this.trail.n, anchor, e, eye, earth, dpr);
    if (f && this.predEci.length) {
      const pts = new Float64Array(this.predEci.length * 3);
      for (let i = 0; i < this.predEci.length; i++) globeOf(geoOf(this.predEci[i], f.spin), pts, i * 3);
      this.drawTrack(this.pred, pts, this.predEci.length, anchor, e, eye, earth, dpr);
    } else {
      this.pred.casing.mesh.visible = this.pred.line.mesh.visible = false;
    }

    // The rocket: its size on screen decides between the model and the dot.
    let px = 0;
    let rocketSeen = false;
    if (showRocket && f) {
      const nose = anchor.dir(globeDir(fixedOf(f.dir, f.spin))).normalize();
      const top = [nose.x * this.length, nose.y * this.length, nose.z * this.length];
      const p0 = clipOf(e, 0, 0, 0), p1 = clipOf(e, top[0], top[1], top[2]);
      rocketSeen = p0[3] > 0 && visible(eye, earth, [0, this.length * 0.5, 0]);
      if (rocketSeen && p1[3] > 0) px = Math.hypot(((p1[0] / p1[3] - p0[0] / p0[3]) * this.size.x) / 2, ((p1[1] / p1[3] - p0[1] / p0[3]) * this.size.y) / 2) / dpr;
      const s = 1;
      const tip = p1;
      const css = (q: number[]) => [((q[0] / q[3] + 1) / 2) * (this.size.x / dpr), ((1 - q[1] / q[3]) / 2) * (this.size.y / dpr)];
      if (rocketSeen && tip[3] > 0) {
        const [ax, ay] = css(p0), [bx, by] = css(tip);
        this.onScreen = { ax, ay, bx, by, r: Math.min(48, ((this.radius * s * Math.max(px, 1)) / this.length) * 1.6) };
      } else this.onScreen = null;
      this.rocket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nose);
      const show = f.thrust > 0.01;
      this.plume.visible = show;
      if (show) {
        const w = this.radius * (0.8 + 2.6 * f.vacuum);
        const len = this.length * (0.25 + 0.5 * f.thrust) * (1 + 0.8 * f.vacuum);
        this.plume.scale.set(w, len, w);
      }
      const sun = anchor.dir(globeDir(fixedOf(f.sun, f.spin))).normalize();
      this.sun.position.copy(sun.multiplyScalar(1000));
      this.sun.target.position.set(0, 0, 0);
      this.sun.intensity = f.shadow ? 0.15 : 2.4;
      this.ambient.intensity = f.shadow ? 0.25 : 0.55;

      // The dot when the model would be a speck.
      const dot = rocketSeen && px < 10;
      this.marker.visible = dot;
      if (dot) {
        const r = (MARKER_PX * dpr) / 2;
        const ox = (r / (this.size.x / 2)) * p0[3], oy = (r / (this.size.y / 2)) * p0[3];
        const cp = this.marker.geometry.getAttribute('clipPos') as THREE.BufferAttribute;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy], i) => cp.setXYZW(i, p0[0] + sx * ox, p0[1] + sy * oy, 0, p0[3]));
        cp.needsUpdate = true;
      }
    } else {
      this.marker.visible = false;
      this.onScreen = null;
    }

    this.camera.projectionMatrix.copy(M);
    this.camera.projectionMatrixInverse.copy(M).invert();
    renderer.resetState();
    renderer.render(this.lines, this.camera);
    if (showRocket && rocketSeen && px >= 2) {
      renderer.clearDepth();
      renderer.render(this.craft, this.camera);
    }
  }

  private drawTrack(t: Track, src: ArrayLike<number>, n: number, anchor: Anchor, e: number[], eye: number[], earth: number[], dpr: number) {
    if (n < 2) {
      t.casing.mesh.visible = t.line.mesh.visible = false;
      return;
    }
    const clip = new Float64Array(n * 4);
    const seen = new Uint8Array(n);
    const along = new Float64Array(n);
    const p = [0, 0, 0];
    let sx = 0, sy = 0, acc = 0;
    for (let i = 0; i < n; i++) {
      anchor.point(src, i * 3, p, 0);
      const q = clipOf(e, p[0], p[1], p[2]);
      clip.set(q, i * 4);
      seen[i] = q[3] > 0 && visible(eye, earth, p) ? 1 : 0;
      if (q[3] > 0) {
        const x = ((q[0] / q[3]) * this.size.x) / 2, y = ((q[1] / q[3]) * this.size.y) / 2;
        if (i > 0) acc += Math.min(1e5, Math.hypot(x - sx, y - sy)) / dpr;
        sx = x;
        sy = y;
      }
      along[i] = acc;
    }
    if (t.hasCasing) t.casing.build(clip, seen, along, n, this.size, dpr);
    t.line.build(clip, seen, along, n, this.size, dpr);
  }
}

const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Closest the chase camera comes, in rocket lengths: the rocket fills the screen, and nearer MapLibre clips it. */
const NEAREST = 2.4;

/**
 * MapLibre's camera for a chase view: the eye `dist` metres from `target`, looking at it from `bearing` and `pitch`
 * (degrees from straight down, measured at the target). MapLibre describes a camera by the point on the ground at the
 * middle of the screen, so the line of sight is followed to the sphere, and pitch and bearing are taken there: on a
 * round planet they differ from the target's by the angle between the two places. Looking too close to the horizon,
 * the line of sight would miss the ground, so the pitch comes down until it hits.
 */
function chase(target: Geo, ground: number, dist: number, bearing: number, pitch: number, camPx: number) {
  const at = new Anchor({ ...target, alt: target.alt + ground });
  const M = at.a;
  let best: { center: [number, number]; zoom: number; pitch: number; bearing: number } | null = null;
  for (let p = pitch; p >= 0 && !best; p -= 2) {
    const pr = p * DEG, br = bearing * DEG;
    const h = [0, 1, 2].map((i) => Math.sin(br) * at.e[i] + Math.cos(br) * at.n[i]);
    const C = [0, 1, 2].map((i) => M[i] + dist * (-Math.sin(pr) * h[i] + Math.cos(pr) * at.u[i]));
    const v = [0, 1, 2].map((i) => (M[i] - C[i]) / dist);
    // C + t·v on the sphere.
    const b = C[0] * v[0] + C[1] * v[1] + C[2] * v[2];
    const c = C[0] * C[0] + C[1] * C[1] + C[2] * C[2] - RG * RG;
    const disc = b * b - c;
    if (disc <= 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t <= 0) continue;
    const G = [0, 1, 2].map((i) => C[i] + t * v[i]);
    const lat = Math.asin(G[1] / RG) / DEG, lon = Math.atan2(G[0], G[2]) / DEG;
    const g = new Anchor({ lat, lon, alt: 0 });
    const up = -(v[0] * g.u[0] + v[1] * g.u[1] + v[2] * g.u[2]); // cos of the pitch at the centre
    const pg = Math.acos(Math.max(-1, Math.min(1, up))) / DEG;
    if (pg > 84) continue;
    const fe = v[0] * g.e[0] + v[1] * g.e[1] + v[2] * g.e[2];
    const fn = v[0] * g.n[0] + v[1] * g.n[1] + v[2] * g.n[2];
    const zoom = Math.log2((camPx * 2 * Math.PI * RG * Math.cos(lat * DEG)) / (512 * t));
    best = { center: [lon, lat], zoom: Math.max(-1, Math.min(21, zoom)), pitch: pg, bearing: Math.atan2(fe, fn) / DEG };
  }
  return { ...(best ?? { center: [target.lon, target.lat] as [number, number], zoom: 3, pitch: 0, bearing }), elevation: 0, roll: 0 };
}

function clipOf(e: number[], x: number, y: number, z: number): [number, number, number, number] {
  return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14], e[3] * x + e[7] * y + e[11] * z + e[15]];
}

/** The eye in the frame of a perspective matrix: the point it sends to clip x = y = w = 0. */
function eyeOf(e: number[]): number[] {
  const rows = [0, 1, 3];
  const m = new THREE.Matrix3().set(
    e[rows[0]], e[4 + rows[0]], e[8 + rows[0]],
    e[rows[1]], e[4 + rows[1]], e[8 + rows[1]],
    e[rows[2]], e[4 + rows[2]], e[8 + rows[2]],
  );
  const b = new THREE.Vector3(-e[12 + rows[0]], -e[12 + rows[1]], -e[12 + rows[2]]);
  return b.applyMatrix3(m.invert()).toArray();
}

/** True if the straight line from the eye to p does not go through the planet first. */
function visible(eye: number[], earth: number[], p: number[]) {
  const cx = eye[0] - earth[0], cy = eye[1] - earth[1], cz = eye[2] - earth[2];
  const dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2];
  const a = dx * dx + dy * dy + dz * dz;
  const b = 2 * (cx * dx + cy * dy + cz * dz);
  const c = cx * cx + cy * cy + cz * cz - RG * RG * 0.99999;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return true;
  const s = (-b - Math.sqrt(disc)) / (2 * a);
  return !(s > 1e-6 && s < 1 - 1e-4);
}
