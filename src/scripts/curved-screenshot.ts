import { Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector2, WebGLRenderer } from 'three';
import { clamp, damp, lerp, pixelRatio, watchVisibility } from './three-support';

// A project screenshot that bends with scroll speed, after the Atlas curved carousel shader
// (caracara-plancus public/curved-carousel.js): 1 unit = 1 CSS pixel, the middle lags behind the edges,
// the edges come toward the viewer and red and blue split slightly. At rest it is flat, and the
// original <img> is shown again, so the page reads exactly as before whenever nothing moves.
const MARGIN = 36;

const vertexShader = `
uniform vec2 uHalf; uniform float uVelocity;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float nx = p.x / uHalf.x;
  float band = 1.0 - nx * nx;
  p.y -= uVelocity * 0.12 * band;
  p.z += abs(uVelocity) * 0.3 * nx * nx;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const fragmentShader = `
uniform sampler2D uMap; uniform vec2 uSize; uniform float uShift; uniform float uRadius;
varying vec2 vUv;
void main() {
  vec4 color = texture2D(uMap, vUv);
  if (abs(uShift) > 0.0001) {
    color.r = texture2D(uMap, vUv + vec2(0.0, uShift)).r;
    color.b = texture2D(uMap, vUv - vec2(0.0, uShift)).b;
  }
  vec2 q = abs(vUv - 0.5) * uSize - (uSize * 0.5 - uRadius);
  float corner = length(max(q, 0.0)) - uRadius;
  float mask = 1.0 - smoothstep(-1.0, 0.5, corner);
  gl_FragColor = vec4(color.rgb, color.a * mask);
  #include <colorspace_fragment>
}`;

export async function mountCurvedScreenshot(image: HTMLImageElement) {
  const parent = image.parentElement;
  if (!parent) return () => {};
  const stage: HTMLElement = parent;
  await image.decode();

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'screenshot-canvas';

  const texture = new Texture(image);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  const radius = parseFloat(getComputedStyle(image).borderTopLeftRadius) || 0;
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: {
      uMap: { value: texture }, uHalf: { value: new Vector2(1, 1) }, uSize: { value: new Vector2(1, 1) },
      uVelocity: { value: 0 }, uShift: { value: 0 }, uRadius: { value: radius },
    },
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1, 32, 16), material);
  const scene = new Scene();
  scene.add(mesh);
  const camera = new PerspectiveCamera(45, 1, 1, 10000);

  const state = { velocity: 0, scroll: window.scrollY, last: performance.now(), visible: true, moving: false };
  let frame = 0;

  function layout() {
    const width = image.offsetWidth, height = image.offsetHeight;
    if (!width || !height) return;
    const canvasWidth = width + MARGIN * 2, canvasHeight = height + MARGIN * 2;
    renderer.setSize(canvasWidth, canvasHeight, false);
    Object.assign(canvas.style, {
      left: `${image.offsetLeft - MARGIN}px`, top: `${image.offsetTop - MARGIN}px`,
      width: `${canvasWidth}px`, height: `${canvasHeight}px`,
    });
    camera.aspect = canvasWidth / canvasHeight;
    camera.position.z = canvasHeight / (2 * Math.tan(Math.PI / 8));
    camera.updateProjectionMatrix();
    mesh.geometry.dispose();
    mesh.geometry = new PlaneGeometry(width, height, 32, 16);
    material.uniforms.uHalf.value.set(width / 2, height / 2);
    material.uniforms.uSize.value.set(width, height);
    renderer.render(scene, camera);
  }
  const resizer = new ResizeObserver(layout);
  resizer.observe(image);

  // The canvas takes over only while the image moves; at rest the <img> is shown again.
  function setMoving(moving: boolean) {
    if (moving === state.moving) return;
    state.moving = moving;
    stage.classList.toggle('is-bending', moving);
  }

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - state.last) / 1000);
    state.last = now;
    const scroll = window.scrollY;
    const raw = clamp((scroll - state.scroll) / Math.max(dt * 60, 0.001), -60, 60);
    state.scroll = scroll;
    state.velocity = lerp(state.velocity, raw, damp(0.12, dt));
    if (Math.abs(state.velocity) < 0.02) {
      if (state.moving) {
        state.velocity = 0;
        material.uniforms.uVelocity.value = 0;
        material.uniforms.uShift.value = 0;
        renderer.render(scene, camera);
        setMoving(false);
      }
      return;
    }
    material.uniforms.uVelocity.value = state.velocity;
    material.uniforms.uShift.value = clamp(state.velocity * 0.0001, -0.004, 0.004);
    renderer.render(scene, camera);
    setMoving(true);
  }

  const stopWatching = watchVisibility(stage, (visible) => {
    if (visible === state.visible) return;
    state.visible = visible;
    cancelAnimationFrame(frame);
    if (visible) {
      state.last = performance.now();
      state.scroll = window.scrollY;
      frame = requestAnimationFrame(tick);
    } else {
      state.velocity = 0;
      setMoving(false);
    }
  });

  stage.append(canvas);
  stage.classList.add('has-bend');
  layout();
  frame = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(frame);
    stopWatching();
    resizer.disconnect();
    mesh.geometry.dispose(); material.dispose(); texture.dispose();
    renderer.dispose();
    canvas.remove();
    stage.classList.remove('has-bend', 'is-bending');
  };
}
