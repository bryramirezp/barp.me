// The 3D view. Scene units are thousands of km; ECI (x, y, z) maps to the scene as (x, z, −y) so the north pole is up.
// The Earth turns with sidereal time and is lit from the Sun's real direction at the playback moment; the Moon sits
// where the ephemeris puts it. Each phase's trajectory is a line drawn up to the playback point.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gmst, julian } from './frames.ts';
import { moonPosition, sunPosition } from './ephem.ts';
import type { V3 } from './vec.ts';

const K = 1e-6; // m → scene units
export const toScene = (p: V3) => new THREE.Vector3(p[0] * K, p[2] * K, -p[1] * K);
const R_E = 6.378137;
const F = 1 / 298.257223563;

function geodetic(lat: number, lon: number, h = 0) {
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  const r = R_E + h;
  // ECEF → scene axes (x, z, −y)
  return new THREE.Vector3(r * Math.cos(la) * Math.cos(lo), r * (1 - F) * Math.sin(la), -r * Math.cos(la) * Math.sin(lo));
}

export interface TrackLine {
  key: string;
  points: THREE.Vector3[];
  times: number[];
  epoch: number; // ms
  color: string;
}

export class FlightScene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  earth = new THREE.Group();
  moon: THREE.Mesh;
  sun: THREE.DirectionalLight;
  marker: THREE.Points;
  lines = new Map<string, { bright: THREE.Line; faint: THREE.Line; track: TrackLine }>();
  private follow: THREE.Vector3 | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.camera = new THREE.PerspectiveCamera(40, 1, 1e-5, 5000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 0.002;
    this.controls.maxDistance = 3000;

    this.scene.background = new THREE.Color('#05070d');
    this.scene.add(new THREE.AmbientLight('#8fa3c8', 0.45)); // enough to read the night side
    this.sun = new THREE.DirectionalLight('#fff3e0', 2.2);
    this.scene.add(this.sun);

    // Earth: dark ocean, a graticule every 15°, and the two places the flight starts and ends.
    const body = new THREE.Mesh(new THREE.SphereGeometry(R_E, 128, 64), new THREE.MeshStandardMaterial({ color: '#1f3d6e', roughness: 0.85, metalness: 0 }));
    body.scale.y = 1 - F;
    this.earth.add(body);
    const grid: number[] = [];
    for (let lat = -75; lat <= 75; lat += 15) {
      for (let lon = 0; lon < 360; lon += 3) grid.push(...geodetic(lat, lon, 0.003).toArray(), ...geodetic(lat, lon + 3, 0.003).toArray());
    }
    for (let lon = 0; lon < 360; lon += 15) {
      for (let lat = -84; lat < 84; lat += 3) grid.push(...geodetic(lat, lon, 0.003).toArray(), ...geodetic(lat + 3, lon, 0.003).toArray());
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
    this.earth.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: '#7f9fd4', transparent: true, opacity: 0.3 })));
    const spots = new THREE.BufferGeometry().setFromPoints([geodetic(28.6272, -80.6208, 0.005), geodetic(29.0, -118.3, 0.005)]);
    this.earth.add(new THREE.Points(spots, new THREE.PointsMaterial({ color: '#ffb46b', size: 5, sizeAttenuation: false })));
    this.scene.add(this.earth);

    this.moon = new THREE.Mesh(new THREE.SphereGeometry(1.7374, 64, 32), new THREE.MeshStandardMaterial({ color: '#b9b4aa', roughness: 1 }));
    this.scene.add(this.moon);
    // From Earth–Moon distances the Moon is a few pixels: a fixed-size dot keeps it findable.
    const mdot = new THREE.BufferGeometry();
    mdot.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.moon.add(new THREE.Points(mdot, new THREE.PointsMaterial({ color: '#d8d3c8', size: 7, sizeAttenuation: false })));

    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.marker = new THREE.Points(mg, new THREE.PointsMaterial({ color: '#ffffff', size: 9, sizeAttenuation: false }));
    this.scene.add(this.marker);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  addTrack(track: TrackLine) {
    const geo = new THREE.BufferGeometry().setFromPoints(track.points);
    const bright = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: track.color }));
    const faint = new THREE.Line(geo.clone(), new THREE.LineBasicMaterial({ color: track.color, transparent: true, opacity: 0.22 }));
    this.scene.add(faint, bright);
    this.lines.set(track.key, { bright, faint, track });
  }

  /** Show the tracks of this phase and the ones before it; the current one is drawn up to time t. */
  setTime(epochMs: number, phaseKey: string, t: number, order: string[]) {
    const jd = julian(new Date(epochMs + t * 1000));
    this.earth.rotation.y = gmst(jd);
    const s = toScene(sunPosition(jd)).normalize().multiplyScalar(500);
    this.sun.position.copy(s);
    this.moon.position.copy(toScene(moonPosition(jd)));
    const idx = order.indexOf(phaseKey);
    for (const [key, l] of this.lines) {
      const i = order.indexOf(key);
      const same = key === phaseKey;
      // The entry flies weeks later: show it only in its own phase; the other tracks show their history.
      const visible = key === 'entry' ? same : phaseKey !== 'entry' && i <= idx;
      l.bright.visible = visible;
      l.faint.visible = same;
      if (!visible) continue;
      const n = same ? upTo(l.track.times, t) : l.track.points.length;
      l.bright.geometry.setDrawRange(0, Math.max(n, 1));
    }
    const cur = this.lines.get(phaseKey);
    if (cur) {
      const p = interpolate(cur.track, t);
      (this.marker.geometry.getAttribute('position') as THREE.BufferAttribute).setXYZ(0, p.x, p.y, p.z);
      this.marker.geometry.getAttribute('position').needsUpdate = true;
      this.marker.visible = true;
      if (this.follow) {
        const d = p.clone().sub(this.follow);
        this.controls.target.add(d);
        this.camera.position.add(d);
        this.follow.copy(p);
      }
    }
  }

  /** Frame a phase: look at `target` from `distance`, from a direction a little above `from`; optionally ride along. */
  frame(target: THREE.Vector3, distance: number, from: THREE.Vector3, follow: boolean) {
    const dir = from.clone().normalize().add(new THREE.Vector3(0, 0.35, 0)).normalize();
    this.controls.target.copy(target);
    this.camera.position.copy(target.clone().add(dir.multiplyScalar(distance)));
    this.follow = follow ? target.clone() : null;
    this.controls.update();
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

/** Number of points with time ≤ t. */
function upTo(times: number[], t: number) {
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function interpolate(track: TrackLine, t: number): THREE.Vector3 {
  const n = upTo(track.times, t);
  if (n <= 0) return track.points[0].clone();
  if (n >= track.points.length) return track.points[track.points.length - 1].clone();
  const t0 = track.times[n - 1], t1 = track.times[n];
  return track.points[n - 1].clone().lerp(track.points[n], (t - t0) / (t1 - t0));
}
