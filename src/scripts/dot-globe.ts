import {
  BufferGeometry, Float32BufferAttribute, Group, OrthographicCamera, Points, Scene, ShaderMaterial, Color, WebGLRenderer,
} from 'three';
import { LAND_MASK, MASK_HEIGHT, MASK_WIDTH } from './land-mask';
import { damp, lerp, pixelRatio, watchVisibility } from './three-support';

// A small dotted Earth for Contact, in the spirit of the RumboT1 and Atlas globes: evenly spaced dots
// on land, the far side fading out, and Santiago de Chile in the accent colour.
const DOTS = 5200;
const HOME = { lat: -33.45, lon: -70.67 };
const RAD = Math.PI / 180;

const vertexShader = `
attribute float aHome;
uniform float uSize; uniform float uPixelRatio;
varying float vAlpha; varying float vHome;
void main() {
  vec3 normal = normalize(mat3(modelMatrix) * position);
  vAlpha = smoothstep(-0.05, 0.35, normal.z);
  vHome = aHome;
  gl_PointSize = uSize * uPixelRatio * (aHome > 0.5 ? 2.6 : 1.0) * (0.75 + 0.25 * max(normal.z, 0.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragmentShader = `
uniform vec3 uInk; uniform vec3 uAccent;
varying float vAlpha; varying float vHome;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float dot = 1.0 - smoothstep(0.42, 0.5, d);
  vec3 color = mix(uInk, uAccent, vHome);
  float alpha = dot * vAlpha * mix(0.55, 1.0, vHome);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;

function decodeMask() {
  const bytes = Uint8Array.from(atob(LAND_MASK), (char) => char.charCodeAt(0));
  return (lat: number, lon: number) => {
    const row = Math.min(MASK_HEIGHT - 1, Math.max(0, Math.floor((90 - lat) / 2)));
    const column = Math.min(MASK_WIDTH - 1, Math.max(0, Math.floor((lon + 180) / 2)));
    const index = row * MASK_WIDTH + column;
    return (bytes[index >> 3] >> (index & 7)) & 1;
  };
}

function toVector(lat: number, lon: number): [number, number, number] {
  return [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
}

export function mountDotGlobe(host: HTMLElement, { still = false } = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');

  // Fibonacci sphere: near-uniform spacing, kept where the 2° land mask says land.
  const isLand = decodeMask();
  const positions: number[] = [], home: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < DOTS; i++) {
    const y = 1 - (2 * (i + 0.5)) / DOTS;
    const lat = Math.asin(y) / RAD;
    const lon = ((((i * golden) / RAD) % 360) + 360) % 360 - 180;
    if (!isLand(lat, lon)) continue;
    positions.push(...toVector(lat, lon));
    home.push(0);
  }
  positions.push(...toVector(HOME.lat, HOME.lon).map((value) => value * 1.002));
  home.push(1);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aHome', new Float32BufferAttribute(home, 1));
  const styles = getComputedStyle(host);
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: {
      uSize: { value: 2.4 }, uPixelRatio: { value: pixelRatio() },
      uInk: { value: new Color(styles.getPropertyValue('--globe-ink').trim() || '#8a8a8a') },
      uAccent: { value: new Color(styles.getPropertyValue('--accent').trim() || '#ed4e22') },
    },
  });
  const globe = new Group();
  globe.add(new Points(geometry, material));
  const scene = new Scene();
  scene.add(globe);
  const camera = new OrthographicCamera(-1.06, 1.06, 1.06, -1.06, -10, 10);

  // Facing Chile: turn the home longitude to the front, then tilt so its latitude sits a little below centre.
  const baseY = -HOME.lon * RAD;
  const baseX = (HOME.lat + 12) * RAD;
  const state = { last: performance.now(), start: performance.now(), visible: true, sway: 0 };
  let frame = 0;

  function render(t: number) {
    globe.rotation.set(baseX, baseY + Math.sin(t * 0.18) * 0.55 * state.sway, 0);
    renderer.render(scene, camera);
  }
  function resize() {
    const size = host.clientWidth;
    if (!size) return;
    renderer.setSize(size, size, false);
    render((performance.now() - state.start) / 1000);
  }
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - state.last) / 1000);
    state.last = now;
    state.sway = lerp(state.sway, 1, damp(0.01, dt));
    render((now - state.start) / 1000);
  }

  host.append(canvas);
  resize();
  host.classList.add('is-ready');

  const stopWatching = still ? () => {} : watchVisibility(host, (visible) => {
    if (visible === state.visible) return;
    state.visible = visible;
    cancelAnimationFrame(frame);
    if (visible) { state.last = performance.now(); frame = requestAnimationFrame(tick); }
  });
  if (!still) frame = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(frame);
    stopWatching();
    resizer.disconnect();
    geometry.dispose(); material.dispose();
    renderer.dispose();
    canvas.remove();
    host.classList.remove('is-ready');
  };
}
