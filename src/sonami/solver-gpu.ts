// Sonami's tsunami model on the GPU (WebGL2 fragment shaders, 32-bit float textures).
// Same equations and discretisation as reference-solver.ts: linear long-wave equations on the sphere,
// Arakawa C grid, leapfrog in time. Each step is two passes over the 1440 x 640 grid:
//   A. continuity: η from the fluxes; also the running peak height and the arrival time (|η| ≥ 1 cm)
//   B. momentum: M and N from the new η, with Coriolis
// The display pass reprojects the wave (or the peak heights so far) to Web Mercator, on the canvas Mapbox shows.
import { COLS, ROWS, CELL_DEG, LAT_SOUTH, EARTH_RADIUS, GRAVITY, EARTH_ROTATION } from './grid.ts';
import { ARRIVAL_THRESHOLD } from './reference-solver.ts';

export type ViewMode = 'wave' | 'peak';
const MODE_INDEX: Record<ViewMode, number> = { wave: 0, peak: 1 };
export const MAX_PROBES = 128;

const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
const int COLS = ${COLS};
const int ROWS = ${ROWS};
const float CELL = ${CELL_DEG.toFixed(6)};
const float LAT_SOUTH = ${LAT_SOUTH.toFixed(1)};
const float R = ${EARTH_RADIUS.toFixed(1)};
const float G = ${GRAVITY.toFixed(4)};
const float OMEGA = ${EARTH_ROTATION.toExponential(8)};
const float PI = 3.14159265358979;
const float DL = CELL * PI / 180.0;
float rowLat(float edge) { return radians(LAT_SOUTH + edge * CELL); }
`;

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const continuity = header + `
uniform sampler2D uState;
uniform sampler2D uStats;
uniform sampler2D uDepth;
uniform float uDt;
uniform float uTime;
uniform float uThreshold;
layout(location = 0) out vec4 oState;
layout(location = 1) out vec4 oStats;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uState, p, 0);
  vec4 st = texelFetch(uStats, p, 0);
  if (texelFetch(uDepth, p, 0).r <= 0.0) { oState = vec4(0.0, s.yz, 0.0); oStats = st; return; }
  float j = float(p.y);
  float mWest = texelFetch(uState, ivec2((p.x + COLS - 1) % COLS, p.y), 0).y;
  float nSouth = p.y > 0 ? texelFetch(uState, ivec2(p.x, p.y - 1), 0).z : 0.0;
  float a = uDt / (R * cos(rowLat(j + 0.5)) * DL);
  float eta = s.x - a * ((s.y - mWest) + (s.z * cos(rowLat(j + 1.0)) - nSouth * cos(rowLat(j))));
  oState = vec4(eta, s.yz, 0.0);
  float arrival = (st.y < 0.0 && abs(eta) >= uThreshold) ? uTime : st.y;
  oStats = vec4(max(st.x, eta), arrival, 0.0, 0.0);
}`;

const momentum = header + `
uniform sampler2D uState;
uniform sampler2D uDepth;
uniform float uDt;
out vec4 oState;
float depthAt(int i, int j) { return texelFetch(uDepth, ivec2(i, j), 0).r; }
vec4 stateAt(int i, int j) { return texelFetch(uState, ivec2(i, j), 0); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int i = p.x, j = p.y, ie = (i + 1) % COLS, iw = (i + COLS - 1) % COLS;
  vec4 s = stateAt(i, j);
  float h = depthAt(i, j);
  float latC = rowLat(float(j) + 0.5), latN = rowLat(float(j) + 1.0);
  float M = 0.0, N = 0.0;
  float hE = depthAt(ie, j);
  if (h > 0.0 && hE > 0.0) {
    vec4 e = stateAt(ie, j);
    float nbar = s.z + e.z;
    if (j > 0) nbar += stateAt(i, j - 1).z + stateAt(ie, j - 1).z;
    M = s.y - G * uDt / (R * cos(latC) * DL) * 0.5 * (h + hE) * (e.x - s.x) + uDt * 2.0 * OMEGA * sin(latC) * 0.25 * nbar;
  }
  if (j < ROWS - 1) {
    float hN = depthAt(i, j + 1);
    if (h > 0.0 && hN > 0.0) {
      vec4 n = stateAt(i, j + 1);
      float mbar = s.y + stateAt(iw, j).y + n.y + stateAt(iw, j + 1).y;
      N = s.z - G * uDt / (R * DL) * 0.5 * (h + hN) * (n.x - s.x) - uDt * 2.0 * OMEGA * sin(latN) * 0.25 * mbar;
    }
  }
  oState = vec4(s.x, M, N, 0.0);
}`;

const probe = header + `
uniform sampler2D uState;
uniform sampler2D uStats;
uniform sampler2D uProbes;
out vec4 oValue;
void main() {
  ivec2 cell = ivec2(texelFetch(uProbes, ivec2(gl_FragCoord.x, 0), 0).xy);
  oValue = vec4(texelFetch(uState, cell, 0).x, texelFetch(uStats, cell, 0).xy, 0.0);
}`;

// Reprojection to Web Mercator (the canvas spans ±85.0511°) with wet-weighted bilinear filtering,
// so values fade out at the coast instead of bleeding onto land.
const display = header + `
uniform sampler2D uState;
uniform sampler2D uStats;
uniform sampler2D uDepth;
uniform vec2 uSize;
uniform int uMode;
out vec4 oColor;

vec3 waveCrest(float t) { return mix(mix(vec3(0.95, 0.45, 0.16), vec3(1.0, 0.78, 0.42), smoothstep(0.25, 0.6, t)), vec3(1.0, 0.98, 0.92), smoothstep(0.6, 1.0, t)); }
vec3 waveTrough(float t) { return mix(vec3(0.12, 0.42, 0.95), vec3(0.62, 0.86, 1.0), smoothstep(0.4, 1.0, t)); }
// Sequential ramp for the peak height, dark violet to pale yellow.
vec3 heat(float t) {
  vec3 a = vec3(0.23, 0.05, 0.42), b = vec3(0.73, 0.18, 0.42), c = vec3(0.98, 0.52, 0.2), d = vec3(1.0, 0.95, 0.62);
  return t < 0.33 ? mix(a, b, t / 0.33) : t < 0.66 ? mix(b, c, (t - 0.33) / 0.33) : mix(c, d, (t - 0.66) / 0.34);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float lon = -180.0 + 360.0 * uv.x;
  float lat = degrees(atan(sinh((uv.y * 2.0 - 1.0) * PI)));
  float gy = (lat - LAT_SOUTH) / CELL - 0.5;
  if (gy < -0.5 || gy > float(ROWS) - 0.5) { oColor = vec4(0.0); return; }
  float gx = (lon + 180.0) / CELL - 0.5;
  float fx = fract(gx), fy = fract(gy);
  int i0 = int(floor(gx)), j0 = int(floor(gy));
  float wet = 0.0, eta = 0.0, peak = 0.0, reached = 0.0;
  for (int k = 0; k < 4; k++) {
    int di = k & 1, dj = k >> 1;
    int i = (i0 + di + COLS) % COLS, j = clamp(j0 + dj, 0, ROWS - 1);
    float w = (di == 1 ? fx : 1.0 - fx) * (dj == 1 ? fy : 1.0 - fy);
    if (texelFetch(uDepth, ivec2(i, j), 0).r <= 0.0) continue;
    vec2 st = texelFetch(uStats, ivec2(i, j), 0).xy;
    wet += w;
    eta += w * texelFetch(uState, ivec2(i, j), 0).x;
    if (st.y >= 0.0) { reached += w; peak += w * st.x; }
  }
  if (wet <= 0.0) { oColor = vec4(0.0); return; }
  float coast = smoothstep(0.15, 0.55, wet);
  eta /= wet;
  vec4 color = vec4(0.0);
  if (uMode == 0) {
    // Log scale from 1 cm to 3 m: centimetre waves stay faint, metres glow.
    float s = clamp(log(1.0 + abs(eta) / 0.01) / log(1.0 + 3.0 / 0.01), 0.0, 1.0);
    vec3 c = eta >= 0.0 ? waveCrest(s) : waveTrough(s);
    color = vec4(c, smoothstep(0.08, 0.6, s) * 0.95);
  } else if (reached > 0.0) {
    // Log scale from 10 cm to 5 m; lower peaks fade out so the beams of energy stand out.
    float s = clamp(log(peak / reached / 0.1) / log(50.0), 0.0, 1.0);
    float fade = smoothstep(0.0, 1.0, log(max(peak / reached, 1e-4) / 0.02) / log(5.0)); // 2 cm to 10 cm
    color = vec4(heat(s), 0.9 * fade * reached / wet);
  }
  color.a *= coast;
  oColor = vec4(color.rgb * color.a, color.a);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

function program(gl: WebGL2RenderingContext, fragment: string) {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Program: ${gl.getProgramInfoLog(p)}`);
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (name: string) => { if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(p, name)); return uniforms.get(name)!; } };
}

export class GpuTsunami {
  readonly canvas: HTMLCanvasElement;
  readonly dt: number;
  time = 0;
  private gl: WebGL2RenderingContext;
  private depthTex: WebGLTexture;
  private state: WebGLTexture[];
  private stats: WebGLTexture[];
  private stateFbo: WebGLFramebuffer[]; // state[k] alone, the momentum target
  private stepFbo: WebGLFramebuffer; // state[1] + stats[1], the continuity target
  private probeTex: WebGLTexture;
  private probeOut: WebGLTexture;
  private probeFbo: WebGLFramebuffer;
  private probeCount = 0;
  private programs: { continuity: ReturnType<typeof program>; momentum: ReturnType<typeof program>; probe: ReturnType<typeof program>; display: ReturnType<typeof program> };

  /** Throws when the browser lacks WebGL2 or rendering to 32-bit float textures. */
  constructor(depth: Float32Array, dt: number, displaySize: number) {
    this.dt = dt;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = displaySize;
    const gl = this.canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, premultipliedAlpha: true });
    if (!gl) throw new Error('webgl2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('float');
    this.gl = gl;
    gl.bindVertexArray(gl.createVertexArray());
    this.programs = { continuity: program(gl, continuity), momentum: program(gl, momentum), probe: program(gl, probe), display: program(gl, display) };
    this.depthTex = this.texture(gl.R32F, COLS, ROWS, gl.RED, depth);
    this.state = [this.texture(gl.RGBA32F, COLS, ROWS), this.texture(gl.RGBA32F, COLS, ROWS)];
    this.stats = [this.texture(gl.RGBA32F, COLS, ROWS), this.texture(gl.RGBA32F, COLS, ROWS)];
    this.stateFbo = this.state.map(t => this.framebuffer([t]));
    this.stepFbo = this.framebuffer([this.state[1], this.stats[1]]);
    this.probeTex = this.texture(gl.RGBA32F, MAX_PROBES, 1);
    this.probeOut = this.texture(gl.RGBA32F, MAX_PROBES, 1);
    this.probeFbo = this.framebuffer([this.probeOut]);
  }

  private texture(format: number, width: number, height: number, layout?: number, data?: Float32Array): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, layout ?? gl.RGBA, gl.FLOAT, data);
    return t;
  }

  private framebuffer(textures: WebGLTexture[]): WebGLFramebuffer {
    const gl = this.gl, f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, k) => gl.COLOR_ATTACHMENT0 + k));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('float');
    return f;
  }

  private bind(unit: number, texture: WebGLTexture, location: WebGLUniformLocation | null) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(location, unit);
  }

  /** Starts a new run from an initial sea-surface displacement (fluxes at rest). */
  load(eta0: Float32Array): void {
    const gl = this.gl, cells = COLS * ROWS;
    const state = new Float32Array(cells * 4), stats = new Float32Array(cells * 4);
    for (let c = 0; c < cells; c++) {
      state[c * 4] = eta0[c];
      stats[c * 4] = Math.max(0, eta0[c]);
      stats[c * 4 + 1] = Math.abs(eta0[c]) >= ARRIVAL_THRESHOLD ? 0 : -1;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.state[0]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLS, ROWS, gl.RGBA, gl.FLOAT, state);
    gl.bindTexture(gl.TEXTURE_2D, this.stats[0]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLS, ROWS, gl.RGBA, gl.FLOAT, stats);
    this.time = 0;
  }

  /** Advances the model by `count` time steps. */
  step(count: number): void {
    const gl = this.gl, { continuity: A, momentum: B } = this.programs;
    gl.viewport(0, 0, COLS, ROWS);
    gl.disable(gl.BLEND);
    for (let n = 0; n < count; n++) {
      // A: state0 + stats0 → state1 + stats1
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stepFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.stats[1], 0);
      gl.useProgram(A.p);
      this.bind(0, this.state[0], A.u('uState'));
      this.bind(1, this.stats[0], A.u('uStats'));
      this.bind(2, this.depthTex, A.u('uDepth'));
      gl.uniform1f(A.u('uDt'), this.dt);
      gl.uniform1f(A.u('uTime'), this.time + this.dt);
      gl.uniform1f(A.u('uThreshold'), ARRIVAL_THRESHOLD);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // B: state1 → state0
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stateFbo[0]);
      gl.useProgram(B.p);
      this.bind(0, this.state[1], B.u('uState'));
      this.bind(1, this.depthTex, B.u('uDepth'));
      gl.uniform1f(B.u('uDt'), this.dt);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [this.stats[0], this.stats[1]] = [this.stats[1], this.stats[0]];
      this.time += this.dt;
    }
  }

  /** Grid cells (row * COLS + col) whose values `readProbes` returns, at most MAX_PROBES. */
  setProbes(cells: number[]): void {
    const gl = this.gl, data = new Float32Array(MAX_PROBES * 4);
    this.probeCount = Math.min(MAX_PROBES, cells.length);
    for (let k = 0; k < this.probeCount; k++) {
      data[k * 4] = Math.max(0, cells[k]) % COLS;
      data[k * 4 + 1] = Math.floor(Math.max(0, cells[k]) / COLS);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.probeTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAX_PROBES, 1, gl.RGBA, gl.FLOAT, data);
  }

  /** For every probe: surface elevation (m), peak elevation so far (m), arrival time (s, -1 before arrival). */
  readProbes(): Float32Array {
    const gl = this.gl, P = this.programs.probe, out = new Float32Array(MAX_PROBES * 4);
    if (!this.probeCount) return out;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.probeFbo);
    gl.viewport(0, 0, MAX_PROBES, 1);
    gl.useProgram(P.p);
    this.bind(0, this.state[0], P.u('uState'));
    this.bind(1, this.stats[0], P.u('uStats'));
    this.bind(2, this.probeTex, P.u('uProbes'));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, MAX_PROBES, 1, gl.RGBA, gl.FLOAT, out);
    return out;
  }

  /** Paints the chosen field on the Web Mercator canvas. */
  render(mode: ViewMode): void {
    const gl = this.gl, D = this.programs.display;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(D.p);
    this.bind(0, this.state[0], D.u('uState'));
    this.bind(1, this.stats[0], D.u('uStats'));
    this.bind(2, this.depthTex, D.u('uDepth'));
    gl.uniform2f(D.u('uSize'), this.canvas.width, this.canvas.height);
    gl.uniform1i(D.u('uMode'), MODE_INDEX[mode]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
