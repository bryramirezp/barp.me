// The 3D view. The physics runs in metres, Earth-centred and inertial; the scene is in kilometres and floats with
// the camera's subject: each frame every position is taken relative to that subject in double precision and turned
// into view axes, so a 100 m rocket on a 6,378 km planet still sits on the ground to the centimetre.
// Rocket mode turns the axes with the rocket too (up is up, the flight goes to the right), so the horizon stays level.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EarthPass } from './earth.ts';
import type { Rocket } from './rockets.ts';
import type { V3 } from '../vuelo/vec.ts';

export type CameraMode = 'rocket' | 'earth' | 'moon';

export interface Frame {
  r: V3; // rocket, m, inertial
  dir: V3; // nose, unit
  n0: V3; // reference plane normal
  spin: number; // Earth's rotation angle, rad
  sun: V3; // unit, towards the Sun
  moon: V3; // m
  thrust: number; // 0..1 of full, for the plume
  vacuum: number; // 0 at sea level, 1 in space
  shadow: boolean; // rocket in the Earth's shadow
}

type M3 = [number, number, number, number, number, number, number, number, number]; // rows
const K = 1e-3; // m → km
const R_KM = 6378.137;
const R_MOON_KM = 1737.4;
const ECI_TO_VIEW: M3 = [1, 0, 0, 0, 0, 1, 0, -1, 0]; // ECI (x, y, z) → view (x, z, −y): north up

const mul = (m: M3, p: V3): V3 => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[3] * p[0] + m[4] * p[1] + m[5] * p[2], m[6] * p[0] + m[7] * p[1] + m[8] * p[2]];
const mulT = (m: M3, p: V3): V3 => [m[0] * p[0] + m[3] * p[1] + m[6] * p[2], m[1] * p[0] + m[4] * p[1] + m[7] * p[2], m[2] * p[0] + m[5] * p[1] + m[8] * p[2]];
const nrm = (a: V3): V3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function plumeTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,246,228,0.95)'); // at the nozzle
  grad.addColorStop(0.45, 'rgba(255,214,160,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A round dot for point markers. */
function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(16, 16, 14, 0, Math.PI * 2);
  g.fill();
  return new THREE.CanvasTexture(c);
}

/** The vehicle as it stands, engines at y = 0, in kilometres. */
export function buildRocket(rocket: Rocket, stage: number, shroud: boolean) {
  const g = new THREE.Group();
  const mat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 });
  const dark = mat('#2b2d31');
  const cyl = (rTop: number, rBot: number, h: number, m: THREE.Material, y: number, x = 0) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop * K, rBot * K, h * K, 32), m);
    mesh.position.set(x * K, (y + h / 2) * K, 0);
    g.add(mesh);
  };
  const stack = rocket.stages.map((s, i) => ({ s, i })).filter(({ s, i }) => i >= stage && !s.parallel);
  const side = rocket.stages.map((s, i) => ({ s, i })).filter(({ s, i }) => i >= stage && s.parallel);
  let y = 0;
  let prevR = 0;
  const bottomR = (stack[0]?.s.look.diameter ?? rocket.payload.diameter) / 2;
  const skirt = Math.min(4, bottomR * 0.7);
  cyl(bottomR * 0.55, bottomR * 0.85, skirt, dark, 0);
  y = skirt;
  const coreBottom = y;
  for (const { s } of stack) {
    const r = s.look.diameter / 2;
    if (prevR && Math.abs(prevR - r) > 0.3) {
      const h = Math.abs(prevR - r) * 1.3;
      cyl(r, prevR, h, mat(s.look.color), y);
      y += h;
    } else if (prevR) {
      cyl(r * 1.002, r * 1.002, 1.2, dark, y); // interstage seam
      y += 1.2;
    }
    cyl(r, r, s.look.length, mat(s.look.color), y);
    y += s.look.length;
    prevR = r;
  }
  const p = rocket.payload;
  const pr = (shroud ? p.diameter : p.diameter * 0.8) / 2;
  if (prevR && Math.abs(prevR - pr) > 0.3) {
    const h = Math.abs(prevR - pr) * 1.1;
    cyl(pr, prevR, h, mat(p.color), y);
    y += h;
  }
  const body = shroud ? p.length * 0.5 : p.length * 0.35;
  cyl(pr, pr, body, mat(p.color), y);
  y += body;
  const nose = shroud ? p.length * 0.5 : p.length * 0.2;
  cyl(shroud ? pr * 0.05 : pr * 0.35, pr, nose, mat(p.color), y);
  y += nose;
  for (const { s } of side) {
    const br = s.look.diameter / 2;
    const cr = (stack[0]?.s.look.diameter ?? 8) / 2;
    for (const sx of [-1, 1]) {
      const x = sx * (cr + br + 0.2);
      cyl(br * 0.8, br * 0.95, skirt * 0.8, dark, coreBottom - skirt * 0.8, x);
      cyl(br, br, s.look.length, mat(s.look.color), coreBottom, x);
      cyl(br * 0.12, br, br * 2.4, mat(s.look.color), coreBottom + s.look.length, x);
    }
  }
  return { group: g, length: y * K, radius: bottomR * K };
}

export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 1e-5, 4e6);
  controls: OrbitControls;
  mode: CameraMode = 'earth';
  /** Off on the setup screen, where only the pads show. */
  rocketVisible = true;
  private earth: EarthPass;
  private moon: THREE.Mesh;
  private sunLight = new THREE.DirectionalLight('#fff4e6', 2.6);
  private ambient = new THREE.AmbientLight('#9fb0c8', 0.22);
  private rocket = new THREE.Group();
  private rocketLength = 0.1;
  private rocketRadius = 0.004;
  private plume: THREE.Mesh;
  private marker: THREE.Points;
  private trail: THREE.Line;
  private trailPts: V3[] = [];
  private pred: THREE.Line;
  private predPts: V3[] = [];
  private predTimes: number[] = [];
  private predMoon: ((t: number) => V3) | null = null;
  private sites: THREE.Points;
  private sitePts: { ecef: V3; on: boolean }[] = [];
  private M: M3 = ECI_TO_VIEW;
  private origin: V3 = [0, 0, 0];
  private lastTarget = new THREE.Vector3();
  private framed = false;
  private last: Frame | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor('#000000');
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.minDistance = 0.02;
    this.controls.maxDistance = 2.5e6;
    this.controls.zoomSpeed = 1.4;
    this.controls.enablePan = false;

    this.earth = new EarthPass(this.renderer);
    this.scene.add(this.earth.mesh);
    this.scene.add(this.sunLight, this.sunLight.target, this.ambient);

    // The Moon: grey regolith, a little darker maria painted in.
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(R_MOON_KM, 96, 48), new THREE.MeshStandardMaterial({ color: '#8f8c87', roughness: 1, metalness: 0 }));
    this.scene.add(this.moon);

    this.scene.add(this.rocket);
    this.plume = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1, 1, 32, 1, true).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ map: plumeTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.plume.renderOrder = 5;
    this.rocket.add(this.plume);

    const one = new THREE.BufferGeometry();
    one.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.marker = new THREE.Points(one, new THREE.PointsMaterial({ color: '#ff6a3d', size: 8, sizeAttenuation: false, depthWrite: false, map: dotTexture(), alphaTest: 0.5, transparent: true }));
    this.marker.renderOrder = 6;
    this.scene.add(this.marker);

    const line = (n: number, material: THREE.LineBasicMaterial | THREE.LineDashedMaterial) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setDrawRange(0, 0);
      const l = new THREE.Line(geo, material);
      l.frustumCulled = false;
      return l;
    };
    this.trail = line(6000, new THREE.LineBasicMaterial({ color: '#d7dde6', transparent: true, opacity: 0.75 }));
    this.pred = line(3000, new THREE.LineDashedMaterial({ color: '#ff6a3d', dashSize: 1, gapSize: 1, transparent: true, opacity: 0.95 }));
    this.scene.add(this.trail, this.pred);

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(64 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.sites = new THREE.Points(sg, new THREE.PointsMaterial({ size: 10, sizeAttenuation: false, vertexColors: true, depthWrite: false, map: dotTexture(), alphaTest: 0.5, transparent: true }));
    this.sites.frustumCulled = false;
    this.sites.renderOrder = 4;
    this.scene.add(this.sites);

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
  }

  resize() {
    const el = this.canvas.parentElement!;
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setRocket(rocket: Rocket, stage: number, shroud: boolean) {
    for (const c of [...this.rocket.children]) if (c !== this.plume) this.rocket.remove(c);
    const b = buildRocket(rocket, stage, shroud);
    for (const c of [...b.group.children]) this.rocket.add(c);
    this.rocketLength = b.length;
    this.rocketRadius = b.radius;
  }

  setSites(list: { ecef: V3; on: boolean }[]) {
    this.sitePts = list;
  }

  clearTrail() {
    this.trailPts = [];
  }

  pushTrail(p: V3) {
    const last = this.trailPts.at(-1);
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 20) return;
    this.trailPts.push(p);
    if (this.trailPts.length >= 6000) this.trailPts = this.trailPts.filter((_, i) => i % 2 === 0 || i === this.trailPts.length - 1);
  }

  setPrediction(points: V3[], times: number[], moonAt: ((t: number) => V3) | null) {
    this.predPts = points;
    this.predTimes = times;
    this.predMoon = moonAt;
  }

  /** Switches the camera's subject; the view is reframed on the next render. */
  setMode(mode: CameraMode) {
    this.mode = mode;
    this.framed = false;
  }

  private basis(f: Frame): { M: M3; origin: V3 } {
    if (this.mode === 'rocket') {
      const Y = nrm(f.r);
      let X = nrm(crs(f.n0, Y));
      if (!isFinite(X[0])) X = [1, 0, 0];
      const Z = crs(X, Y);
      return { M: [...X, ...Y, ...Z] as M3, origin: f.r };
    }
    if (this.mode === 'moon') return { M: ECI_TO_VIEW, origin: f.moon };
    return { M: ECI_TO_VIEW, origin: [0, 0, 0] };
  }

  /** Inertial metres → view kilometres. */
  private toView(p: V3, out = new THREE.Vector3()) {
    const d = mul(this.M, [p[0] - this.origin[0], p[1] - this.origin[1], p[2] - this.origin[2]]);
    return out.set(d[0] * K, d[1] * K, d[2] * K);
  }

  private frameCamera(f: Frame) {
    const c = this.camera;
    if (this.mode === 'rocket') {
      const dist = Math.max(0.12, this.rocketLength * 2.6);
      const target = new THREE.Vector3(0, this.rocketLength * 0.5, 0);
      c.position.copy(target).add(new THREE.Vector3(-0.42, 0.12, 1).normalize().multiplyScalar(dist));
      this.controls.target.copy(target);
    } else if (this.mode === 'earth') {
      const toRocket = this.toView(f.r).normalize();
      const dist = Math.max(R_KM * 3.4, Math.hypot(...f.r) * K * 1.9);
      c.position.copy(toRocket.multiplyScalar(dist)).add(new THREE.Vector3(0, dist * 0.25, 0));
      this.controls.target.set(0, 0, 0);
    } else {
      const toEarth = this.toView([0, 0, 0]).normalize();
      c.position.copy(toEarth.multiplyScalar(-14_000)).add(new THREE.Vector3(0, 5_000, 0));
      this.controls.target.set(0, 0, 0);
    }
    this.lastTarget.copy(this.controls.target);
    this.controls.minDistance = this.mode === 'rocket' ? 0.02 : this.mode === 'earth' ? R_KM + 60 : R_MOON_KM + 40;
    c.near = this.mode === 'rocket' ? 1e-5 : 1;
    c.updateProjectionMatrix();
    this.controls.update();
    this.framed = true;
  }

  /** Points the Earth view at a place on the ground (setup screen). */
  lookAt(ecef: V3, spin: number) {
    const c = Math.cos(spin), s = Math.sin(spin);
    const eci: V3 = [c * ecef[0] - s * ecef[1], s * ecef[0] + c * ecef[1], ecef[2]];
    const dir = new THREE.Vector3(...mul(ECI_TO_VIEW, nrm(eci)));
    const dist = this.camera.position.length() || R_KM * 3.4;
    this.flyTo = { from: this.camera.position.clone().normalize(), to: dir, dist: Math.max(dist, R_KM * 2.2), k: 0 };
  }
  private flyTo: { from: THREE.Vector3; to: THREE.Vector3; dist: number; k: number } | null = null;

  render(f: Frame, dtReal: number) {
    this.last = f;
    const { M, origin } = this.basis(f);
    this.M = M;
    this.origin = origin;
    if (!this.framed) this.frameCamera(f);

    if (this.flyTo && this.mode === 'earth') {
      const ft = this.flyTo;
      ft.k = Math.min(1, ft.k + dtReal / 0.9);
      const e = 1 - Math.pow(1 - ft.k, 3);
      const dir = ft.from.clone().lerp(ft.to, e).normalize();
      this.camera.position.copy(dir.multiplyScalar(ft.dist));
      if (ft.k >= 1) this.flyTo = null;
    }

    // Rocket: base at its physics position, nose along the thrust.
    const rocketPos = this.toView(f.r);
    const nose = new THREE.Vector3(...mul(M, f.dir)).normalize();
    this.rocket.position.copy(rocketPos);
    this.rocket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nose);
    if (this.mode === 'rocket') {
      // Keep the camera's framing while the subject's centre moves along the tilted rocket.
      const target = nose.clone().multiplyScalar(this.rocketLength * 0.5);
      const delta = target.clone().sub(this.lastTarget);
      this.camera.position.add(delta);
      this.controls.target.copy(target);
      this.lastTarget.copy(target);
    }
    const L = this.rocketLength;
    const show = f.thrust > 0.01;
    this.plume.visible = show;
    if (show) {
      const w = this.rocketRadius * (0.8 + 2.6 * f.vacuum);
      const len = L * (0.25 + 0.5 * f.thrust) * (1 + 0.8 * f.vacuum);
      this.plume.scale.set(w, len, w);
    }
    this.controls.update();
    this.camera.updateMatrixWorld();

    // Moon.
    this.toView(f.moon, this.moon.position);

    // Light: the Sun, or almost nothing inside the Earth's shadow.
    const sun = new THREE.Vector3(...mul(M, f.sun)).normalize();
    this.sunLight.position.copy(rocketPos).add(sun.clone().multiplyScalar(10));
    this.sunLight.target.position.copy(rocketPos);
    this.sunLight.intensity = f.shadow ? 0.05 : 2.6;
    this.ambient.intensity = f.shadow ? 0.06 : 0.22;

    // Earth pass.
    const cp = this.camera.position;
    const toFixed = new THREE.Matrix3();
    {
      // world → ECI is Mᵀ; ECI → Earth-fixed is a rotation by −spin about z.
      const c = Math.cos(f.spin), s = Math.sin(f.spin);
      const Rz = new THREE.Matrix3().set(c, s, 0, -s, c, 0, 0, 0, 1);
      const Mt = new THREE.Matrix3().set(M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]);
      toFixed.multiplyMatrices(Rz, Mt);
    }
    // The centre relative to the camera in double precision.
    const dO = mul(M, [-origin[0], -origin[1], -origin[2]]);
    this.earth.update(this.camera, [dO[0] * K - cp.x, dO[1] * K - cp.y, dO[2] * K - cp.z], toFixed, sun);

    // Marker when the rocket is smaller than a few pixels.
    const dist = cp.distanceTo(rocketPos);
    const px = (L / dist) * (this.renderer.domElement.clientHeight / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.rocket.visible = this.rocketVisible;
    this.marker.visible = this.rocketVisible && px < 10;
    this.marker.position.copy(rocketPos);

    this.writeLine(this.trail, this.trailPts, (p, o) => this.toView(p, o), f.r);
    const moonNow = f.moon;
    const predMoon = this.predMoon;
    this.writeLine(this.pred, this.predPts, (p, o, i) => {
      if (this.mode === 'moon' && predMoon) {
        const m = predMoon(this.predTimes[i]);
        return this.toView([p[0] - m[0] + moonNow[0], p[1] - m[1] + moonNow[1], p[2] - m[2] + moonNow[2]], o);
      }
      return this.toView(p, o);
    });
    const span = this.controls.target.distanceTo(cp);
    const dm = this.pred.material as THREE.LineDashedMaterial;
    dm.dashSize = span * 0.014;
    dm.gapSize = span * 0.011;
    this.pred.computeLineDistances();

    // Launch sites.
    const pos = this.sites.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.sites.geometry.getAttribute('color') as THREE.BufferAttribute;
    const c = Math.cos(f.spin), s = Math.sin(f.spin);
    const v = new THREE.Vector3();
    this.sitePts.slice(0, 64).forEach((st, i) => {
      const e = st.ecef;
      const lift = 1 + 15 / R_KM;
      this.toView([(c * e[0] - s * e[1]) * lift, (s * e[0] + c * e[1]) * lift, e[2] * lift], v);
      pos.setXYZ(i, v.x, v.y, v.z);
      if (st.on) col.setXYZ(i, 1, 0.42, 0.24);
      else col.setXYZ(i, 0.85, 0.88, 0.92);
    });
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.sites.geometry.setDrawRange(0, Math.min(64, this.sitePts.length));

    this.renderer.render(this.scene, this.camera);
  }

  private writeLine(line: THREE.Line, pts: V3[], map: (p: V3, out: THREE.Vector3, i: number) => THREE.Vector3, tail?: V3) {
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const max = attr.count;
    const n = Math.min(pts.length, max - 1);
    const off = pts.length - n;
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      map(pts[off + i], v, off + i);
      attr.setXYZ(i, v.x, v.y, v.z);
    }
    let count = n;
    if (tail && n > 0) {
      map(tail, v, 0);
      attr.setXYZ(n, v.x, v.y, v.z);
      count++;
    }
    attr.needsUpdate = true;
    line.geometry.setDrawRange(0, count);
  }

  /** The point on the ground under a screen position, inertial metres, or null off the planet. */
  pick(clientX: number, clientY: number): V3 | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0.5);
    const dir = ndc.unproject(this.camera).sub(this.camera.position).normalize();
    const o = this.camera.position;
    const dO = mul(this.M, [-this.origin[0], -this.origin[1], -this.origin[2]]);
    const C: V3 = [dO[0] * K - o.x, dO[1] * K - o.y, dO[2] * K - o.z];
    const b = dir.x * C[0] + dir.y * C[1] + dir.z * C[2];
    const cc = C[0] * C[0] + C[1] * C[1] + C[2] * C[2] - R_KM * R_KM;
    const disc = b * b - cc;
    if (disc < 0 || b < 0) return null;
    const t = b - Math.sqrt(disc);
    const hit: V3 = [o.x + dir.x * t, o.y + dir.y * t, o.z + dir.z * t];
    const eci = mulT(this.M, [hit[0] / K, hit[1] / K, hit[2] / K]);
    return [eci[0] + this.origin[0], eci[1] + this.origin[1], eci[2] + this.origin[2]];
  }

  /** Screen position (CSS px) of an inertial point, or null when it is behind the camera or the Earth. */
  project(p: V3): { x: number; y: number } | null {
    const v = this.toView(p);
    const cam = this.camera.position;
    // Hidden by the Earth?
    const dO = mul(this.M, [-this.origin[0], -this.origin[1], -this.origin[2]]);
    const C = new THREE.Vector3(dO[0] * K, dO[1] * K, dO[2] * K);
    const d = v.clone().sub(cam);
    const len = d.length();
    d.normalize();
    const oc = C.clone().sub(cam);
    const b = d.dot(oc);
    const disc = b * b - (oc.lengthSq() - R_KM * R_KM * 0.999);
    if (disc > 0 && b - Math.sqrt(disc) < len * 0.999 && b > 0) return null;
    v.project(this.camera);
    if (v.z > 1) return null;
    const rect = this.canvas.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height };
  }

  get lastFrame() {
    return this.last;
  }
}
