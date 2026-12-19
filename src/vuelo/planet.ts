// The Earth for the near-Earth views (liftoff, orbit, reentry): the planet engine from Bateleur's Atlas, MapLibre GL in
// globe projection over OpenFreeMap's OpenStreetMap tiles, with the same atmosphere and deep-space colour. The
// trajectories are a three.js custom layer drawn inside MapLibre with its own globe matrix, so they sit at their real
// altitude over the real map. MapLibre's globe depth does not match a custom layer's, so what lies behind the planet is
// worked out from the camera position, and lines are built as screen-space ribbons (three's fat-line shader assumes a
// view space this combined matrix does not have).
//
// MapLibre's globe space is a unit sphere (radius = 6,371,008.8 m), north along +Y, longitude 0 on the equator along +Z
// and 90° E along +X: the same frame its getMatrixForModel builds. A point at latitude φ, longitude λ and height h is
// (1 + h/R)·(cos φ sin λ, sin φ, cos φ cos λ).

import maplibregl, { type CustomLayerInterface, type CustomRenderMethodInput, type Map as MlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';
import { gmst, julian } from './frames.ts';
import type { V3 } from './vec.ts';

const R_GLOBE = 6371008.8;
const LINE_PX = 3; // trajectory width on screen, CSS pixels
const MARKER_PX = 16; // vehicle dot diameter, CSS pixels
// Bateleur's Atlas: a soft blue horizon around the globe; deep space is the container's dark background.
const atmosphere = { 'sky-color': 'rgb(36, 92, 223)', 'horizon-color': 'rgb(186, 210, 235)', 'fog-color': 'rgb(186, 210, 235)', 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] } as const;
const spaceColor = 'rgb(6, 7, 14)';
// OpenFreeMap: free OpenStreetMap vector tiles without a key; its sources carry the required attribution.
const baseStyle = 'https://tiles.openfreemap.org/styles/liberty';

const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F);

export interface Geo {
  lat: number; // deg, geodetic
  lon: number; // deg
  alt: number; // m
}

/** Earth-fixed geodetic position of an ECI point at Julian date jd. */
export function geodeticOf(p: V3, jd: number): Geo {
  const th = gmst(jd);
  const c = Math.cos(th), s = Math.sin(th);
  const x = c * p[0] + s * p[1], y = -s * p[0] + c * p[1], z = p[2];
  const r = Math.hypot(x, y);
  // Bowring's method, one iteration: metres of error at most for these altitudes.
  const b = A * (1 - F);
  const ep2 = (A * A - b * b) / (b * b);
  const beta = Math.atan2(A * z, b * r);
  const lat = Math.atan2(z + ep2 * b * Math.sin(beta) ** 3, r - E2 * A * Math.cos(beta) ** 3);
  const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  const alt = r / Math.cos(lat) - N;
  return { lat: (lat * 180) / Math.PI, lon: (Math.atan2(y, x) * 180) / Math.PI, alt };
}

/** Point in MapLibre's globe space. */
export function globePoint(g: Geo, out = new THREE.Vector3()): THREE.Vector3 {
  const la = (g.lat * Math.PI) / 180, lo = (g.lon * Math.PI) / 180;
  const k = 1 + g.alt / R_GLOBE;
  return out.set(k * Math.cos(la) * Math.sin(lo), k * Math.sin(la), k * Math.cos(la) * Math.cos(lo));
}

interface Track {
  line: THREE.Mesh;
  positions: Float32Array; // globe-space points, three per sample
  eci: V3[];
  times: number[];
  epochJd: number;
  /** Fixed tracks follow the ground (each point at its own time); a turning track is the inertial path at the current moment. */
  turning: boolean;
}

class TrackLayer implements CustomLayerInterface {
  id = 'vuelo-tracks';
  type = 'custom' as const;
  renderingMode = '3d' as const;
  scene = new THREE.Scene();
  camera = new THREE.Camera();
  renderer: THREE.WebGLRenderer | null = null;
  marker: THREE.Mesh;
  /** The track being shown and how many of its points have been flown; the marker's globe position. */
  active: { track: Track; n: number } | null = null;
  markerAt: THREE.Vector3 | null = null;
  private eye = new THREE.Vector3();
  private main = new THREE.Matrix4();
  private size = new THREE.Vector2();

  constructor() {
    // The vehicle: a round accent dot with a dark ring, so it reads over ocean, land and clouds alike. A quad written
    // in clip space each frame, the circle drawn in the fragment shader.
    const g = new THREE.BufferGeometry();
    g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setAttribute('clipPos', new THREE.Float32BufferAttribute(new Float32Array(16), 4));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    this.marker = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: 'attribute vec4 clipPos; attribute vec2 corner; varying vec2 vC; void main() { vC = corner; gl_Position = clipPos; }',
      fragmentShader: `varying vec2 vC;
        void main() {
          float r = length(vC);
          if (r > 1.0) discard;
          gl_FragColor = r > 0.62 ? vec4(0.02, 0.027, 0.05, 1.0) : vec4(1.0, 0.706, 0.42, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    }));
    this.marker.frustumCulled = false;
    this.marker.renderOrder = 2;
    this.marker.visible = false;
    this.scene.add(this.marker);
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
    this.renderer.autoClear = false;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    if (!this.renderer) return;
    this.renderer.getDrawingBufferSize(this.size);
    this.main.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
    this.camera.projectionMatrix.copy(this.main);
    this.camera.projectionMatrixInverse.copy(this.main).invert();
    this.locateEye();
    this.cull();
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Where the camera is in globe space. A perspective matrix sends the eye to clip x = y = w = 0, so the eye solves
   * the 3×3 system formed by those three rows. MapLibre's depth buffer in globe mode does not match a custom layer's
   * depth, so instead of depth testing, what lies behind the planet is found from the eye (see visible()).
   */
  private locateEye() {
    const e = this.main.elements; // column-major
    const rows = [0, 1, 3];
    const A = new THREE.Matrix3().set(
      e[rows[0]], e[4 + rows[0]], e[8 + rows[0]],
      e[rows[1]], e[4 + rows[1]], e[8 + rows[1]],
      e[rows[2]], e[4 + rows[2]], e[8 + rows[2]],
    );
    const b = new THREE.Vector3(-e[12 + rows[0]], -e[12 + rows[1]], -e[12 + rows[2]]);
    this.eye.copy(b.applyMatrix3(A.invert()));
  }

  /** True if the straight line from the eye to p does not pass through the planet first. */
  private visible(x: number, y: number, z: number) {
    const C = this.eye;
    const dx = x - C.x, dy = y - C.y, dz = z - C.z;
    const a = dx * dx + dy * dy + dz * dz;
    const b = 2 * (C.x * dx + C.y * dy + C.z * dz);
    const c = C.lengthSq() - 1;
    const disc = b * b - 4 * a * c;
    if (disc <= 0) return true;
    const s = (-b - Math.sqrt(disc)) / (2 * a);
    return !(s > 1e-6 && s < 1 - 1e-4);
  }

  /**
   * Rebuild the flown part of the active track as a ribbon LINE_PX wide on screen, from the segments whose two ends are
   * in sight; hide the marker if it is behind the planet. Vertices are written straight in clip space.
   */
  private cull() {
    if (this.active) {
      const { track, n } = this.active;
      const p = track.positions;
      const clip: number[] = [];
      const index: number[] = [];
      const e = this.main.elements;
      const project = (i: number) => {
        const x = p[i], y = p[i + 1], z = p[i + 2];
        return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14], e[3] * x + e[7] * y + e[11] * z + e[15]];
      };
      const hw = this.size.x / 2, hh = this.size.y / 2;
      const half = (LINE_PX * Math.min(devicePixelRatio, 2)) / 2;
      for (let i = 0; i + 1 < n; i++) {
        const a = i * 3, b = a + 3;
        if (!this.visible(p[a], p[a + 1], p[a + 2]) || !this.visible(p[b], p[b + 1], p[b + 2])) continue;
        const ca = project(a), cb = project(b);
        if (ca[3] <= 0 || cb[3] <= 0) continue;
        // Direction in pixels, its perpendicular back in NDC.
        const dx = (cb[0] / cb[3] - ca[0] / ca[3]) * hw, dy = (cb[1] / cb[3] - ca[1] / ca[3]) * hh;
        const len = Math.hypot(dx, dy) || 1;
        const ox = (-dy / len) * (half / hw), oy = (dx / len) * (half / hh);
        const v = clip.length / 4;
        // z = 0: depth is not used (visibility is worked out above) and MapLibre's far plane hugs the globe.
        for (const [c, sg] of [[ca, 1], [ca, -1], [cb, 1], [cb, -1]] as const) clip.push(c[0] + ox * sg * c[3], c[1] + oy * sg * c[3], 0, c[3]);
        index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
      const g = track.line.geometry;
      g.setAttribute('clipPos', new THREE.Float32BufferAttribute(clip, 4));
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((clip.length / 4) * 3), 3));
      g.setIndex(index);
      track.line.visible = index.length > 0;
    }
    const m = this.markerAt;
    this.marker.visible = !!m && this.visible(m.x, m.y, m.z);
    if (m && this.marker.visible) {
      const e = this.main.elements;
      const cx = e[0] * m.x + e[4] * m.y + e[8] * m.z + e[12], cy = e[1] * m.x + e[5] * m.y + e[9] * m.z + e[13];
      const cw = e[3] * m.x + e[7] * m.y + e[11] * m.z + e[15];
      const r = MARKER_PX * Math.min(devicePixelRatio, 2) / 2;
      const ox = (r / (this.size.x / 2)) * cw, oy = (r / (this.size.y / 2)) * cw;
      const cp = this.marker.geometry.getAttribute('clipPos') as THREE.BufferAttribute;
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      corners.forEach(([sx, sy], i) => cp.setXYZW(i, cx + sx * ox, cy + sy * oy, 0, cw));
      cp.needsUpdate = true;
    }
  }
}

export class Planet {
  map: MlMap;
  layer = new TrackLayer();
  tracks = new Map<string, Track>();
  ready: Promise<void>;
  private follow = false;

  constructor(container: HTMLElement) {
    container.style.background = spaceColor;
    this.map = new maplibregl.Map({ container, style: baseStyle, center: [-80.62, 28.63], zoom: 1.5, attributionControl: false, pixelRatio: Math.min(devicePixelRatio, 2) });
    this.map.addControl(new maplibregl.AttributionControl({ compact: true }));
    this.ready = new Promise((resolve) => {
      this.map.on('style.load', () => {
        this.map.setProjection({ type: 'globe' });
        this.map.setSky(atmosphere as unknown as maplibregl.SkySpecification);
        this.map.addLayer(this.layer);
        resolve();
      });
    });
    for (const type of ['mousedown', 'touchstart', 'wheel'] as const) this.map.on(type, () => (this.follow = false));
  }

  addTrack(key: string, eci: V3[], times: number[], epochMs: number, color: string, turning: boolean) {
    const c = new THREE.Color(color).convertLinearToSRGB(); // the raw shader writes sRGB as is
    const material = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Vector3(c.r, c.g, c.b) } },
      vertexShader: 'attribute vec4 clipPos; void main() { gl_Position = clipPos; }',
      fragmentShader: 'uniform vec3 color; void main() { gl_FragColor = vec4(color, 1.0); }',
      depthTest: false,
      depthWrite: false,
    });
    const line = new THREE.Mesh(new THREE.BufferGeometry(), material);
    line.frustumCulled = false;
    line.visible = false;
    this.layer.scene.add(line);
    const t: Track = { line, positions: new Float32Array(eci.length * 3), eci, times, epochJd: julian(new Date(epochMs)), turning };
    this.tracks.set(key, t);
    if (!turning) this.place(t, 0);
  }

  /** Write a track's points into its geometry: each at its own time, or all at `t` for a turning track. */
  private place(tr: Track, t: number) {
    const v = new THREE.Vector3();
    for (let i = 0; i < tr.eci.length; i++) {
      const jd = tr.epochJd + (tr.turning ? t : tr.times[i]) / 86400;
      globePoint(geodeticOf(tr.eci[i], jd), v);
      tr.positions.set([v.x, v.y, v.z], i * 3);
    }
  }

  /** Show `key`'s track up to time t (s from its epoch) with the marker at the vehicle. */
  setTime(key: string, t: number) {
    for (const [k, tr] of this.tracks) if (k !== key) tr.line.visible = false;
    const tr = this.tracks.get(key);
    if (!tr) return;
    if (tr.turning) this.place(tr, t);
    let n = 0;
    while (n < tr.times.length && tr.times[n] <= t) n++;
    this.layer.active = { track: tr, n }; // drawn (and culled) at the next frame
    // Marker: interpolate the ECI position at t, place it at t.
    const i = Math.max(0, Math.min(tr.times.length - 2, n - 1));
    const k = Math.max(0, Math.min(1, (t - tr.times[i]) / (tr.times[i + 1] - tr.times[i] || 1)));
    const a = tr.eci[i], b = tr.eci[i + 1] ?? a;
    const p: V3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const g = geodeticOf(p, tr.epochJd + t / 86400);
    const m = globePoint(g);
    this.layer.markerAt = m; // placed on screen at the next frame
    if (this.follow) this.map.jumpTo({ center: [g.lon, g.lat] });
    this.map.triggerRepaint();
  }

  /** Point the camera; `follow` keeps the vehicle centred until the user moves the map. */
  view(center: [number, number], zoom: number, pitch: number, bearing: number, follow = false) {
    this.follow = follow;
    this.map.jumpTo({ center, zoom, pitch, bearing });
  }

  resize() {
    this.map.resize();
  }
}

/** Ground point of an ECI position at a time, for framing views. */
export function groundOf(p: V3, epochMs: number, t: number): [number, number] {
  const g = geodeticOf(p, julian(new Date(epochMs)) + t / 86400);
  return [g.lon, g.lat];
}
