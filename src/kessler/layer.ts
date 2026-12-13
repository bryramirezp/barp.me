// The sky, drawn by three.js inside Mapbox's own WebGL context as a custom layer, with Mapbox's globe camera.
// Every object's position is worked out on the GPU each frame from its orbit (the model of orbits.ts in GLSL), so the
// whole catalogue, a cloud of fragments and millions of hypothetical satellites can move at any speed.
import * as THREE from 'three';
import type mapboxgl from 'mapbox-gl';
import { J2, J3, KE, gmst, stateAt, type MeanOrbit } from './orbits.ts';

export const GLOBE_RADIUS = 8192 / (2 * Math.PI); // Mapbox's globe world space: a sphere this size, see CustomLayerRenderParameters
const TWO_PI = 2 * Math.PI;

/** Mapbox globe coordinates of a TEME position (Earth radii) at a time: Earth's rotation, then Mapbox's axes. */
export function temeToGlobe(ms: number): THREE.Matrix4 {
  const g = gmst(ms), c = Math.cos(g), s = Math.sin(g), R = GLOBE_RADIUS;
  // ECEF x = c·x + s·y, y = −s·x + c·y, z = z; Mapbox (x, y, z) = (ECEF y, −ECEF z, ECEF x).
  return new THREE.Matrix4().set(
    -s * R, c * R, 0, 0,
    0, 0, -R, 0,
    c * R, s * R, 0, 0,
    0, 0, 0, 1,
  );
}

const COMMON = /* glsl */ `
precision highp float;
precision highp int;
uniform mat4 u_viewProj;
uniform mat4 u_teme;
uniform vec3 u_eye;
uniform float u_globe;
uniform float u_pixelRatio;
uniform float u_zoomSize;

// Hidden when the line of sight from the camera crosses the Earth first.
bool behindEarth(vec3 p) {
  if (dot(u_viewProj * vec4(p, 1.0), vec4(0.0, 0.0, 0.0, 1.0)) <= 0.0) return true;
  vec3 d = p - u_eye;
  float a = dot(d, d), b = dot(u_eye, d), c = dot(u_eye, u_eye) - u_globe * u_globe * 0.998;
  float disc = b * b - a * c;
  if (disc <= 0.0) return false;
  float t = (-b - sqrt(disc)) / a;
  return t > 0.0 && t < 1.0;
}

// True when a point in front of the Earth is seen against it (not against space): drawn fainter so the map shows.
bool overEarth(vec3 p) {
  vec3 d = p - u_eye;
  float a = dot(d, d), b = dot(u_eye, d), c = dot(u_eye, u_eye) - u_globe * u_globe;
  return b * b - a * c > 0.0;
}

// Projects a globe point; clip z is pinned mid-range so the far plane never cuts high orbits (occlusion is done above).
vec4 project(vec3 globe) {
  vec4 clip = u_viewProj * vec4(globe, 1.0);
  if (clip.w <= 0.0) return vec4(2.0, 2.0, 2.0, 1.0); // behind the camera: high orbits can be
  clip.z = 0.0;
  return clip;
}
`;

// SGP4's mean-element core without drag and deep-space terms: the GLSL twin of stateAt in orbits.ts.
const SGP4_LITE = /* glsl */ `
const float J2 = ${J2.toExponential(9)};
const float J3OJ2 = ${(J3 / J2).toExponential(9)};
const float KE = ${KE.toFixed(10)};
const float TWO_PI = 6.283185307179586;

vec3 temePosition(float am, float ep, float inc, float nodep, float argpp, float mp, float nm) {
  float cosi = cos(inc), sini = sin(inc);
  float aycof = -0.5 * J3OJ2 * sini;
  float xlcof = -0.25 * J3OJ2 * sini * (3.0 + 5.0 * cosi) / max(1.0 + cosi, 1.5e-12);
  float axnl = ep * cos(argpp);
  float temp = 1.0 / (am * (1.0 - ep * ep));
  float aynl = ep * sin(argpp) + temp * aycof;
  float xl = mp + argpp + nodep + temp * xlcof * axnl;
  float u = mod(xl - nodep, TWO_PI);
  float eo1 = u;
  for (int k = 0; k < 10; k++) {
    float s = sin(eo1), c = cos(eo1);
    float step = (u - aynl * c + axnl * s - eo1) / (1.0 - c * axnl - s * aynl);
    eo1 += clamp(step, -0.95, 0.95);
  }
  float sineo1 = sin(eo1), coseo1 = cos(eo1);
  float ecose = axnl * coseo1 + aynl * sineo1, esine = axnl * sineo1 - aynl * coseo1;
  float el2 = axnl * axnl + aynl * aynl, pl = am * (1.0 - el2), rl = am * (1.0 - ecose);
  float betal = sqrt(1.0 - el2);
  temp = esine / (1.0 + betal);
  float sinu = am / rl * (sineo1 - aynl - axnl * temp), cosu = am / rl * (coseo1 - axnl + aynl * temp);
  float su = atan(sinu, cosu);
  float sin2u = 2.0 * cosu * sinu, cos2u = 1.0 - 2.0 * sinu * sinu;
  temp = 1.0 / pl;
  float temp1 = 0.5 * J2 * temp, temp2 = temp1 * temp;
  float con41 = 3.0 * cosi * cosi - 1.0, x1mth2 = 1.0 - cosi * cosi, x7thm1 = 7.0 * cosi * cosi - 1.0;
  float mrt = rl * (1.0 - 1.5 * temp2 * betal * con41) + 0.5 * temp1 * x1mth2 * cos2u;
  su -= 0.25 * temp2 * x7thm1 * sin2u;
  float xnode = nodep + 1.5 * temp2 * cosi * sin2u;
  float xinc = inc + 1.5 * temp2 * cosi * sini * cos2u;
  float sinsu = sin(su), cossu = cos(su), snod = sin(xnode), cnod = cos(xnode), sinI = sin(xinc), cosI = cos(xinc);
  return mrt * vec3(-snod * cosI * sinsu + cnod * cossu, cnod * cosI * sinsu + snod * cossu, sinI * sinsu);
}
`;

const DOT_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 v_color;
out vec4 color;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float a = v_color.a * smoothstep(1.0, 0.35, r);
  color = vec4(v_color.rgb * a, a);
}
`;

const CATALOG_VERTEX = /* glsl */ `
${COMMON}
${SGP4_LITE}
in vec4 orbitA; // a (ER), e, i, group
in vec4 orbitB; // node, argument of perigee, mean anomaly at the base time; mean-anomaly rate
in vec4 orbitC; // node rate, perigee rate, half ṅ (rad/min²), Brouwer mean motion
uniform float u_tau; // minutes since the base time
uniform vec4 u_colors[8];
uniform float u_sizes[8];
uniform int u_selected;
out vec4 v_color;
void main() {
  int group = int(orbitA.w + 0.5);
  vec4 tint = u_colors[group];
  float t = u_tau;
  vec3 teme = temePosition(orbitA.x, orbitA.y, orbitA.z, orbitB.x + orbitC.x * t, orbitB.y + orbitC.y * t, orbitB.z + orbitB.w * t + orbitC.z * t * t, orbitC.w);
  vec3 globe = (u_teme * vec4(teme, 1.0)).xyz;
  bool selected = gl_VertexID == u_selected;
  if (tint.a <= 0.0 || behindEarth(globe)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  gl_Position = project(globe);
  bool against = overEarth(globe);
  gl_PointSize = (selected ? 11.0 : u_sizes[group] * u_zoomSize * (against ? 0.8 : 1.0)) * u_pixelRatio;
  v_color = selected ? vec4(1.0) : vec4(tint.rgb, tint.a * (against && group != 6 ? 0.4 : 1.0));
}
`;

const SHELL_VERTEX = /* glsl */ `
${COMMON}
uniform vec4 u_shell; // radius (ER), inclination, planes, satellites per plane
uniform vec3 u_motion; // argument of latitude and node turned since launch; phasing factor
uniform float u_stride;
uniform vec4 u_color;
out vec4 v_color;
void main() {
  int id = int(float(gl_VertexID) * u_stride);
  int perPlane = int(u_shell.w), planes = int(u_shell.z);
  int plane = id / perPlane, slot = id - plane * perPlane;
  float node = TWO_PI_S * float(plane) / float(planes) + u_motion.y;
  float u = TWO_PI_S * (float(slot) + u_motion.z * float(plane) / float(planes)) / float(perPlane) + u_motion.x;
  float ci = cos(u_shell.y), si = sin(u_shell.y), cn = cos(node), sn = sin(node), cu = cos(u), su = sin(u);
  vec3 teme = u_shell.x * vec3(cu * cn - su * ci * sn, cu * sn + su * ci * cn, su * si);
  vec3 globe = (u_teme * vec4(teme, 1.0)).xyz;
  if (behindEarth(globe)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  gl_Position = project(globe);
  bool against = overEarth(globe);
  gl_PointSize = 2.0 * u_zoomSize * u_pixelRatio * (against ? 0.8 : 1.0);
  v_color = vec4(u_color.rgb, u_color.a * (against ? 0.55 : 1.0));
}
`.replace('uniform vec4 u_shell;', 'const float TWO_PI_S = 6.283185307179586;\nuniform vec4 u_shell;');

// The future mode's sky: circular orbits, one per object a scenario puts in a shell, each with a fixed random slot so
// a shell fills in place as its count grows. Inclinations are drawn from today's catalogue, by kind.
const FUTURE_VERTEX = /* glsl */ `
${COMMON}
const float TWO_PI_F = 6.283185307179586;
const float KE_F = ${KE.toFixed(10)};
const float J2_F = ${J2.toExponential(9)};
in vec3 position; // altitude (km), kind (0 working, 1 derelict, 2 debris), index within its shell and kind
uniform float u_tau; // minutes
uniform float u_incl[96]; // 32 sampled inclinations per kind
uniform vec4 u_kinds[3];
out vec4 v_color;
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  int kind = int(position.y + 0.5);
  vec3 seed = vec3(position.z, position.y * 17.0 + 3.0, floor(position.x / 20.0));
  float inc = u_incl[kind * 32 + int(hash(seed) * 31.999)];
  float a = 1.0 + position.x / 6378.135;
  float n = KE_F / pow(a, 1.5), ci = cos(inc), k = 1.5 * J2_F * n / (a * a);
  float node = TWO_PI_F * hash(seed + 11.7) - k * ci * u_tau;
  float u = TWO_PI_F * hash(seed + 23.1) + n * u_tau;
  float si = sin(inc), cn = cos(node), sn = sin(node), cu = cos(u), su = sin(u);
  vec3 globe = (u_teme * vec4(a * vec3(cu * cn - su * ci * sn, cu * sn + su * ci * cn, su * si), 1.0)).xyz;
  vec4 tint = u_kinds[kind];
  if (tint.a <= 0.0 || behindEarth(globe)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  gl_Position = project(globe);
  bool against = overEarth(globe);
  gl_PointSize = (kind == 2 ? 1.1 : 1.5) * u_zoomSize * u_pixelRatio * (against ? 0.8 : 1.0);
  v_color = vec4(tint.rgb, tint.a * (against ? 0.45 : 1.0));
}
`;

const LINE_VERTEX = /* glsl */ `
${COMMON}
in vec3 position; // TEME, Earth radii
uniform vec4 u_color;
out vec4 v_color;
void main() {
  vec3 globe = (u_teme * vec4(position, 1.0)).xyz;
  gl_Position = project(globe);
  v_color = behindEarth(globe) ? vec4(u_color.rgb, u_color.a * 0.18) : u_color;
}
`;
const LINE_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 v_color;
out vec4 color;
void main() { color = vec4(v_color.rgb * v_color.a, v_color.a); }
`;

const blend = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, depthTest: false, depthWrite: false, transparent: true } as const;
const lineBlend = { ...blend, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

/** Packs orbits for the GPU, re-expressed at a base time so the shader only needs minutes since then (float precision). */
function pack(orbits: MeanOrbit[], groups: ArrayLike<number>, baseMs: number) {
  const n = orbits.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) {
    const o = orbits[k], t = (baseMs - o.epochMs) / 60000;
    A.set([o.a, o.e, o.i, groups[k]], k * 4);
    B.set([(o.raan + o.raanDot * t) % TWO_PI, (o.argp + o.argpDot * t) % TWO_PI, (o.m + o.mDot * t + o.mDDot * t * t) % TWO_PI, o.mDot + 2 * o.mDDot * t], k * 4);
    C.set([o.raanDot, o.argpDot, o.mDDot, o.n], k * 4);
  }
  return { A, B, C };
}

export interface Shell { altitudeKm: number; inclination: number; count: number; launchedMs: number; color: string }

const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), Infinity); // these geometries hold no positions to bound
const REBASE_MIN = 720; // re-express the orbits every 12 simulated hours

export class SkyLayer implements mapboxgl.CustomLayerInterface {
  readonly id = 'kessler-sky';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  time = Date.now();
  colors: string[] = [];
  visible: boolean[] = [];
  selected = -1; // index into the drawn catalogue + fragments
  /** The last camera, for picking. */
  viewProj = new THREE.Matrix4();
  eye = new THREE.Vector3();

  private map: mapboxgl.Map | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private uniforms = {
    u_viewProj: { value: new THREE.Matrix4() }, u_teme: { value: new THREE.Matrix4() }, u_eye: { value: new THREE.Vector3() },
    u_globe: { value: GLOBE_RADIUS }, u_pixelRatio: { value: 1 }, u_zoomSize: { value: 1 },
  };
  private catalogUniforms = { u_tau: { value: 0 }, u_colors: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, u_sizes: { value: [1.5, 1.1, 1.3, 1.6, 1.1, 1.1, 2.0, 2] }, u_selected: { value: -1 } };
  private points: THREE.Points | null = null;
  private orbits: MeanOrbit[] = [];
  private groups: number[] = [];
  private baseMs = 0;
  private shells: { shell: Shell; points: THREE.Points; uniforms: Record<string, THREE.IUniform> }[] = [];
  private line: THREE.Line;
  private lineUniforms = { u_color: { value: new THREE.Vector4(1, 1, 1, 0.7) } };
  /** 'future' hides today's sky and shows the scenario's instead. */
  mode: 'now' | 'future' = 'now';
  private future: THREE.Points | null = null;
  private futureUniforms = { u_tau: { value: 0 }, u_incl: { value: new Array<number>(96).fill(0) }, u_kinds: { value: [0, 1, 2].map(() => new THREE.Vector4()) } };
  private futureBaseMs = 0;

  constructor() {
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(361 * 3), 3));
    this.line = new THREE.Line(lineGeometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, uniforms: { ...this.uniforms, ...this.lineUniforms }, ...lineBlend,
    }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.scene.add(this.line);
  }

  onAdd(map: mapboxgl.Map, gl: WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl });
    this.renderer.autoClear = false;
  }

  onRemove() { this.renderer?.dispose(); this.renderer = null; }

  /** The catalogue plus any fragments, as one drawn set (group per object). */
  setObjects(orbits: MeanOrbit[], groups: number[]) {
    this.orbits = orbits;
    this.groups = groups;
    this.rebase(this.time);
  }

  private rebase(ms: number) {
    this.baseMs = ms;
    const { A, B, C } = pack(this.orbits, this.groups, ms);
    if (this.points) { this.scene.remove(this.points); this.points.geometry.dispose(); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('orbitA', new THREE.BufferAttribute(A, 4));
    geometry.setAttribute('orbitB', new THREE.BufferAttribute(B, 4));
    geometry.setAttribute('orbitC', new THREE.BufferAttribute(C, 4));
    // three.js counts vertices from a "position" attribute; the shader ignores it.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(this.orbits.length), 1));
    geometry.boundingSphere = EVERYWHERE;
    const material = this.points?.material ?? new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: CATALOG_VERTEX, fragmentShader: DOT_FRAGMENT, uniforms: { ...this.uniforms, ...this.catalogUniforms }, ...blend,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  addShell(shell: Shell, maxDrawn: number) {
    const planes = Math.max(1, Math.round(Math.sqrt(shell.count / 2))), perPlane = Math.ceil(shell.count / planes);
    const drawn = Math.min(shell.count, maxDrawn), stride = shell.count / drawn;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(drawn), 1));
    geometry.boundingSphere = EVERYWHERE;
    const color = new THREE.Color(shell.color);
    const uniforms = {
      u_shell: { value: new THREE.Vector4(1 + shell.altitudeKm / 6378.135, shell.inclination, planes, perPlane) },
      u_motion: { value: new THREE.Vector3(0, 0, 1) }, u_stride: { value: stride },
      u_color: { value: new THREE.Vector4(color.r, color.g, color.b, Math.max(0.12, Math.min(0.9, 2400 / Math.sqrt(drawn) / 40))) },
    };
    const points = new THREE.Points(geometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: SHELL_VERTEX, fragmentShader: DOT_FRAGMENT, uniforms: { ...this.uniforms, ...uniforms }, ...blend,
    }));
    points.frustumCulled = false;
    this.scene.add(points);
    this.shells.push({ shell, points, uniforms });
    return { drawn, planes, perPlane };
  }

  clearShells() {
    for (const { points } of this.shells) { this.scene.remove(points); points.geometry.dispose(); (points.material as THREE.Material).dispose(); }
    this.shells = [];
  }

  /** Sets up the future sky: room for this many points, inclinations sampled by kind (radians), colours by kind. */
  initFuture(capacity: number, inclinations: number[][], colors: string[]) {
    this.disposeFuture();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.boundingSphere = EVERYWHERE;
    geometry.setDrawRange(0, 0);
    this.futureUniforms.u_incl.value = inclinations.flatMap(list => Array.from({ length: 32 }, (_, k) => list[k % list.length] ?? 0));
    colors.forEach((hex, k) => { const c = new THREE.Color(hex); this.futureUniforms.u_kinds.value[k].set(c.r, c.g, c.b, k === 2 ? 0.75 : 0.85); });
    this.future = new THREE.Points(geometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: FUTURE_VERTEX, fragmentShader: DOT_FRAGMENT, uniforms: { ...this.uniforms, ...this.futureUniforms }, ...blend,
    }));
    this.future.frustumCulled = false;
    this.futureBaseMs = this.time;
    this.scene.add(this.future);
  }

  /** The points to draw now: (altitude km, kind, index) triples, at most the capacity given to initFuture. */
  setFuturePoints(points: Float32Array, count: number) {
    if (!this.future) return;
    const attribute = this.future.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = Math.min(count, attribute.count);
    (attribute.array as Float32Array).set(points.subarray(0, n * 3));
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, n * 3);
    attribute.needsUpdate = true;
    this.future.geometry.setDrawRange(0, n);
  }

  setFutureKinds(visible: boolean[]) {
    this.futureUniforms.u_kinds.value.forEach((v, k) => { v.w = visible[k] ? (k === 2 ? 0.75 : 0.85) : 0; });
  }

  private disposeFuture() {
    if (!this.future) return;
    this.scene.remove(this.future);
    this.future.geometry.dispose();
    (this.future.material as THREE.Material).dispose();
    this.future = null;
  }

  /** Draws the orbit of the selected object (TEME, frozen at the current time). */
  private updateLine() {
    if (this.selected < 0 || !this.orbits[this.selected]) { this.line.visible = false; return; }
    const o = this.orbits[this.selected], period = TWO_PI / o.mDot, attribute = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const state = { r: [0, 0, 0], v: [0, 0, 0] };
    for (let k = 0; k <= 360; k++) {
      stateAt(o, this.time + (k / 360) * period * 60000, state);
      attribute.setXYZ(k, state.r[0], state.r[1], state.r[2]);
    }
    attribute.needsUpdate = true;
    this.line.visible = true;
  }

  render(_gl: WebGL2RenderingContext, _matrix: number[], ...rest: unknown[]) {
    // The camera comes last, after the globe-only arguments (CustomLayerRenderParameters).
    const params = rest.find((arg): arg is { projectionMatrix: Float64Array; viewMatrix: Float64Array } => !!arg && typeof arg === 'object' && 'viewMatrix' in arg);
    if (!this.renderer || !this.map || !params?.projectionMatrix) return;
    const view = new THREE.Matrix4().fromArray(Array.from(params.viewMatrix));
    this.viewProj.fromArray(Array.from(params.projectionMatrix)).multiply(view);
    this.eye.set(0, 0, 0).applyMatrix4(view.clone().invert());
    if (Math.abs(this.time - this.baseMs) > REBASE_MIN * 60000) this.rebase(this.time);

    const u = this.uniforms;
    u.u_viewProj.value.copy(this.viewProj);
    u.u_eye.value.copy(this.eye);
    u.u_teme.value.copy(temeToGlobe(this.time));
    u.u_pixelRatio.value = devicePixelRatio || 1;
    u.u_zoomSize.value = Math.min(2.4, Math.max(0.8, 0.7 + this.map.getZoom() * 0.3));
    this.catalogUniforms.u_tau.value = (this.time - this.baseMs) / 60000;
    this.catalogUniforms.u_selected.value = this.selected;
    this.colors.forEach((hex, k) => { const c = new THREE.Color(hex); this.catalogUniforms.u_colors.value[k].set(c.r, c.g, c.b, this.visible[k] === false ? 0 : k === 6 ? 0.95 : 0.7); });
    for (const { shell, uniforms } of this.shells) {
      const minutes = (this.time - shell.launchedMs) / 60000, a = 1 + shell.altitudeKm / 6378.135;
      const n = KE / a ** 1.5, k = (1.5 * J2 * n) / (a * a), ci = Math.cos(shell.inclination);
      const uDot = n + 0.5 * k * (3 * ci * ci - 1) + 0.5 * k * (5 * ci * ci - 1), nodeDot = -k * ci;
      (uniforms.u_motion.value as THREE.Vector3).set((uDot * minutes) % TWO_PI, (nodeDot * minutes) % TWO_PI, 1);
    }
    this.updateLine();
    const now = this.mode === 'now';
    if (this.points) this.points.visible = now;
    for (const { points } of this.shells) points.visible = now;
    if (!now) this.line.visible = false;
    if (this.future) { this.future.visible = !now; this.futureUniforms.u_tau.value = (this.time - this.futureBaseMs) / 60000; }

    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    // Hand Mapbox back a clean context: no vertex array, program or texture of three's left bound.
    this.renderer.resetState();
    this.map.triggerRepaint();
  }

  /** The drawn object nearest a screen point (CSS px), if one is within reach and in front of the Earth. */
  pick(x: number, y: number, width: number, height: number, reachPx = 14): number {
    const teme = temeToGlobe(this.time), state = { r: [0, 0, 0], v: [0, 0, 0] }, p = new THREE.Vector3(), clip = new THREE.Vector4();
    let best = -1, bestD = reachPx * reachPx;
    for (let k = 0; k < this.orbits.length; k++) {
      if (this.visible[this.groups[k]] === false) continue;
      stateAt(this.orbits[k], this.time, state);
      p.set(state.r[0], state.r[1], state.r[2]).applyMatrix4(teme);
      clip.set(p.x, p.y, p.z, 1).applyMatrix4(this.viewProj);
      if (clip.w <= 0) continue;
      const sx = ((clip.x / clip.w + 1) / 2) * width, sy = ((1 - clip.y / clip.w) / 2) * height;
      const d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d >= bestD || this.hidden(p)) continue;
      best = k; bestD = d;
    }
    return best;
  }

  private hidden(p: THREE.Vector3): boolean {
    const d = p.clone().sub(this.eye), a = d.dot(d), b = this.eye.dot(d), c = this.eye.dot(this.eye) - GLOBE_RADIUS * GLOBE_RADIUS * 0.998;
    const disc = b * b - a * c;
    if (disc <= 0) return false;
    const t = (-b - Math.sqrt(disc)) / a;
    return t > 0 && t < 1;
  }
}
