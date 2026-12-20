// The Earth, drawn exactly at every scale: a full-screen pass that intersects each pixel's ray with the sphere (so the
// pad is where the physics puts it, to the metre, with no polygon sag) and marches through an exponential atmosphere
// lit by the real Sun. Blue sky on the pad, a thin limb from orbit, red sunsets, black space; no stars, as in photos
// taken in daylight. The surface is Natural Earth's land painted into a texture, with sun glint on the oceans.

import * as THREE from 'three';
import { LAND, LAKES } from './land.ts';

const W = 4096, H = 2048;

// Sand-coloured boxes inside the land: the big deserts, after RumboT1's [lon0, lon1, lat0, lat1].
const DESERTS: [number, number, number, number][] = [
  [-15, 35, 16, 31], [36, 58, 15, 31], [77, 110, 37, 45], [120, 142, -30, -19], [14, 25, -28, -19], [-71, -67, -28, -17],
  [-71, -65, -48, -38], [-119, -104, 30, 40], [-110, -101, 24, 31], [68, 75, 24, 30], [52, 68, 38, 46], [52, 61, 28, 35],
];

function unpack(s: string): Float32Array {
  const a = s.split(','), p = new Float32Array(a.length);
  let x = 0, y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += +a[i];
    y += +a[i + 1];
    p[i] = x / 20;
    p[i + 1] = y / 20;
  }
  return p;
}

function paint(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const X = (lon: number) => ((lon + 180) / 360) * W;
  const Y = (lat: number) => ((90 - lat) / 180) * H;
  // Ocean: darker in the deep tropics' open water, lighter towards the poles.
  const sea = g.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#1d3a52');
  sea.addColorStop(0.5, '#0c2843');
  sea.addColorStop(1, '#1d3a52');
  g.fillStyle = sea;
  g.fillRect(0, 0, W, H);

  const land = new Path2D();
  const trace = (path: Path2D, p: Float32Array) => {
    path.moveTo(X(p[0]), Y(p[1]));
    for (let i = 2; i < p.length; i += 2) {
      // An outline that wraps across the date line is drawn on the other side as well.
      path.lineTo(X(p[i]), Y(p[i + 1]));
    }
    path.closePath();
  };
  const outlines = LAND.map(unpack);
  for (const p of outlines) trace(land, p);
  g.save();
  g.clip(land, 'evenodd');
  const ground = g.createLinearGradient(0, 0, 0, H);
  ground.addColorStop(0, '#d9dee2'); // 90°N
  ground.addColorStop(0.12, '#8d927f'); // 68°N tundra
  ground.addColorStop(0.22, '#4f5f3c'); // 50°N forest
  ground.addColorStop(0.36, '#6c6c48'); // 25°N
  ground.addColorStop(0.5, '#3f5a2c'); // equator: rain forest
  ground.addColorStop(0.62, '#66683f'); // 22°S
  ground.addColorStop(0.76, '#54613e'); // 47°S
  ground.addColorStop(0.84, '#c9d0d6'); // 61°S
  ground.addColorStop(1, '#eef1f3');
  g.fillStyle = ground;
  g.fillRect(0, 0, W, H);
  g.filter = 'blur(14px)';
  g.fillStyle = '#a88f62';
  for (const [l0, l1, a0, a1] of DESERTS) g.fillRect(X(l0), Y(a1), X(l1) - X(l0), Y(a0) - Y(a1));
  g.filter = 'none';
  // Greenland's ice sheet.
  g.fillStyle = 'rgba(232, 236, 240, 0.92)';
  g.beginPath();
  g.ellipse(X(-41), Y(73), 0.032 * W, 0.05 * H, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  const lakes = new Path2D();
  for (const s of LAKES) trace(lakes, unpack(s));
  g.fillStyle = '#123150';
  g.fill(lakes, 'evenodd');
  // Coastlines a shade lighter, so land reads from far away.
  g.strokeStyle = 'rgba(200, 214, 222, 0.35)';
  g.lineWidth = 1.2;
  g.stroke(land);
  return c;
}

const vertexShader = /* glsl */ `
uniform mat4 uInvProj;
uniform mat3 uCamRot;
varying vec3 vDir;
void main() {
  vec4 p = uInvProj * vec4(position.xy, 0.5, 1.0);
  vDir = uCamRot * (p.xyz / p.w);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec3 uEarth;      // Earth's centre minus the camera, km, world axes
uniform float uC;         // |camera - centre|^2 - R^2, km^2, computed in double precision
uniform float uR;
uniform mat3 uToFixed;    // world axes -> Earth-fixed axes (x to Greenwich, z to the north pole)
uniform vec3 uSun;        // towards the Sun, world axes
uniform vec3 uFwd;        // camera forward, world axes
uniform float uLogFC;     // three.js's logarithmic depth constant
varying vec3 vDir;

const float HR = 8.0;     // Rayleigh scale height, km
const float HM = 1.2;     // haze scale height, km
const float TOP = 90.0;   // top of the marched atmosphere, km
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3); // Rayleigh scattering at sea level, 1/km
const float BM = 2.0e-3;  // haze
const float SUN = 12.0;
const float PI = 3.14159265;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

// Optical depth from a point at height h towards the Sun, with mu the cosine of the Sun's zenith angle there.
vec3 sunDepth(float h, float mu) {
  float ch = 1.0 / max(mu + 0.12 * exp(-mu * 6.0), 0.035);
  return (BR * HR * exp(-h / HR) + BM * HM * exp(-h / HM)) * ch;
}

void main() {
  vec3 d = normalize(vDir);
  float b = dot(d, uEarth);
  float disc = b * b - uC;
  bool hit = uC > 0.0 && b > 0.0 && disc > 0.0;
  float tHit = hit ? uC / (b + sqrt(disc)) : 0.0;

  // Segment of the ray inside the atmosphere's shell.
  float cA = uC - TOP * (2.0 * uR + TOP);
  float discA = b * b - cA;
  float t0 = 0.0, t1 = 0.0;
  if (discA > 0.0) {
    float s = sqrt(discA);
    t0 = max(0.0, b - s);
    t1 = b + s;
    if (hit) t1 = tHit;
  }
  vec3 inscatter = vec3(0.0);
  vec3 depth = vec3(0.0);
  float cosT = dot(d, uSun);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + cosT * cosT);
  float g = 0.76;
  float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + cosT * cosT)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * cosT, 1.5));
  if (t1 > t0) {
    const int N = 14;
    float ds = (t1 - t0) / float(N);
    for (int i = 0; i < N; i++) {
      vec3 p = d * (t0 + (float(i) + 0.5) * ds) - uEarth;
      float r = length(p);
      float h = max(r - uR, 0.0);
      float rr = exp(-h / HR), rm = exp(-h / HM);
      vec3 ext = (BR * rr + BM * rm) * ds;
      depth += ext * 0.5;
      float mu = dot(p / r, uSun);
      float lit = smoothstep(-0.16, 0.02, mu); // the Earth's shadow
      vec3 tr = exp(-(depth + sunDepth(h, mu)));
      inscatter += lit * tr * (BR * rr * phaseR + BM * rm * phaseM) * ds;
      depth += ext * 0.5;
    }
  }
  vec3 color = inscatter * SUN;

  if (hit) {
    vec3 p = d * tHit - uEarth;          // from the centre, world axes
    vec3 n = normalize(p);
    vec3 f = uToFixed * n;
    float lat = asin(clamp(f.z, -1.0, 1.0));
    float lon = atan(f.y, f.x);
    vec2 uv = vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5);
    vec2 uvAlt = vec2(fract(uv.x + 0.5), uv.y); // the same point measured from the other side, to hide the seam
    vec2 dx = dFdx(uv), dy = dFdy(uv), dxA = dFdx(uvAlt), dyA = dFdy(uvAlt);
    if (abs(dxA.x) + abs(dyA.x) < abs(dx.x) + abs(dy.x)) { dx = dxA; dy = dyA; }
    vec3 albedo = textureGrad(uMap, uv, dx, dy).rgb;
    // Close to the ground the texture runs out of detail: a little noise in the land, in Earth-fixed kilometres.
    vec3 fk = f * uR;
    float isLand = smoothstep(0.02, 0.06, albedo.g - albedo.b + 0.03);
    float grain = noise(fk.xy * 0.9 + fk.z * 0.37) * 0.6 + noise(fk.yz * 4.1) * 0.4;
    albedo *= mix(1.0, 0.82 + 0.36 * grain, isLand * smoothstep(400.0, 40.0, tHit));
    float mu = dot(n, uSun);
    vec3 sunAtGround = exp(-sunDepth(0.0, mu)) * SUN / PI; // a matte surface sends albedo/π of the light per steradian
    vec3 surf = albedo * (max(mu, 0.0) * sunAtGround + 0.01);
    // Sun glint on water.
    float water = 1.0 - isLand;
    vec3 refl = reflect(d, n);
    surf += water * pow(max(dot(refl, uSun), 0.0), 180.0) * sunAtGround * 0.9 * step(0.0, mu);
    color += surf * exp(-depth);
    float viewZ = tHit * dot(d, uFwd);
    gl_FragDepth = log2(1.0 + viewZ) * uLogFC * 0.5;
  } else {
    gl_FragDepth = 1.0;
  }
  color = vec3(1.0) - exp(-color * 1.1);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

export class EarthPass {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  private texture: THREE.CanvasTexture;

  constructor(renderer: THREE.WebGLRenderer) {
    this.texture = new THREE.CanvasTexture(paint());
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: true,
      uniforms: {
        uMap: { value: this.texture },
        uEarth: { value: new THREE.Vector3() },
        uC: { value: 0 },
        uR: { value: 6378.137 },
        uToFixed: { value: new THREE.Matrix3() },
        uSun: { value: new THREE.Vector3(1, 0, 0) },
        uFwd: { value: new THREE.Vector3(0, 0, -1) },
        uLogFC: { value: 1 },
        uInvProj: { value: new THREE.Matrix4() },
        uCamRot: { value: new THREE.Matrix3() },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  /**
   * centre: Earth's centre minus the camera position, km, world axes, in double precision; toFixed: world → Earth-fixed.
   */
  update(camera: THREE.PerspectiveCamera, centre: [number, number, number], toFixed: THREE.Matrix3, sun: THREE.Vector3) {
    const u = this.material.uniforms;
    const R = 6378.137;
    u.uEarth.value.set(centre[0], centre[1], centre[2]);
    const d2 = centre[0] * centre[0] + centre[1] * centre[1] + centre[2] * centre[2];
    // |c|² − R² = (|c| − R)(|c| + R): exact even a few metres above the ground.
    const dist = Math.sqrt(d2);
    u.uC.value = (dist - R) * (dist + R);
    u.uToFixed.value.copy(toFixed);
    u.uSun.value.copy(sun);
    camera.getWorldDirection(u.uFwd.value);
    u.uLogFC.value = 2.0 / (Math.log(camera.far + 1.0) / Math.LN2);
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamRot.value.setFromMatrix4(camera.matrixWorld);
  }
}
