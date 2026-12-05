import { BoxGeometry, Group, Mesh, MeshBasicMaterial, OrthographicCamera, Scene, WebGLRenderer } from 'three';
import { clamp, damp, lerp, pixelRatio, watchVisibility } from './three-support';

// The hero asterisk as three solid bars. Units follow the SVG viewBox (80 × 80): each bar is 70 long and 9 thick,
// crossing at 0°, 60° and 120°. Front faces use the exact accent colour, so at rest it matches the SVG;
// darker side faces only show while it turns.
const ACCENT = '#ed4e22';
const SIDE = '#b5391a';
const EDGE = '#cc4220';

export function mountAsterisk(host: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');

  const camera = new OrthographicCamera(-40, 40, 40, -40, -100, 100);
  const scene = new Scene();
  const star = new Group();
  scene.add(star);

  // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z (back).
  const side = new MeshBasicMaterial({ color: SIDE });
  const edge = new MeshBasicMaterial({ color: EDGE });
  const face = new MeshBasicMaterial({ color: ACCENT });
  const geometry = new BoxGeometry(9, 70, 9);
  for (const angle of [0, Math.PI / 3, -Math.PI / 3]) {
    const bar = new Mesh(geometry, [side, side, edge, edge, face, face]);
    bar.rotation.z = angle;
    star.add(bar);
  }

  const state = { tiltX: 0, tiltY: 0, targetX: 0, targetY: 0, last: performance.now(), start: performance.now(), visible: true };
  let frame = 0;

  function resize() {
    const size = host.clientWidth;
    if (size) renderer.setSize(size, size, false);
  }
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);
  resize();

  // Leans toward a mouse pointer anywhere on the page; touch input leaves it to its own slow motion.
  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const box = host.getBoundingClientRect();
    const dx = (event.clientX - (box.left + box.width / 2)) / window.innerWidth;
    const dy = (event.clientY - (box.top + box.height / 2)) / window.innerHeight;
    state.targetY = clamp(dx * 1.4, -0.6, 0.6);
    state.targetX = clamp(dy * 1.4, -0.6, 0.6);
  }
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - state.last) / 1000);
    state.last = now;
    const t = (now - state.start) / 1000;
    state.tiltX = lerp(state.tiltX, state.targetX, damp(0.06, dt));
    state.tiltY = lerp(state.tiltY, state.targetY, damp(0.06, dt));
    star.rotation.set(state.tiltX + Math.sin(t * 0.45) * 0.18, state.tiltY + Math.sin(t * 0.6) * 0.5, t * 0.12);
    renderer.render(scene, camera);
  }

  const stopWatching = watchVisibility(host, (visible) => {
    if (visible === state.visible) return;
    state.visible = visible;
    cancelAnimationFrame(frame);
    if (visible) { state.last = performance.now(); frame = requestAnimationFrame(tick); }
  });

  host.append(canvas);
  renderer.render(scene, camera);
  host.classList.add('is-3d');
  frame = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(frame);
    stopWatching();
    resizer.disconnect();
    window.removeEventListener('pointermove', onPointerMove);
    geometry.dispose(); side.dispose(); edge.dispose(); face.dispose();
    renderer.dispose();
    canvas.remove();
    host.classList.remove('is-3d');
  };
}
