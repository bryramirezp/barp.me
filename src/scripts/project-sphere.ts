import {
  AmbientLight, CanvasTexture, Color, DirectionalLight, EdgesGeometry, Float32BufferAttribute, BufferGeometry, Group,
  IcosahedronGeometry, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, Scene, SphereGeometry, SRGBColorSpace, Vector2, Vector3,
  WebGLRenderer,
} from 'three';
import { damp, lerp, pixelRatio, watchVisibility } from './three-support';

// The Work section as a sphere you turn by hand: a Goldberg polyhedron (the dual of a subdivided icosahedron),
// 12 pentagons and 30 hexagons, each its own raised tile. One pentagon carries the brand; the projects sit on the
// ring of hexagons around it, then outward.

export interface SphereSlot { number: string; name: string; soon?: boolean }
interface Options {
  still?: boolean;
  // Slot shown as selected from the start, without turning the sphere to it.
  initial?: number | null;
  onSelect?: (slot: number) => void;
  // The brand tile was clicked: it stands for barp.me itself (about, experience, contact).
  onBrand?: () => void;
  onHover?: (slot: number | null) => void;
}

const INK = new Color('#101010');
const PAPER = new Color('#ffffff');
const TILE = new Color('#f2f2f2');
const EMPTY_HOVER = new Color('#c9c9c9');
const ACCENT = new Color('#ed4e22');
const SIDE = new Color('#d2d2d2');
const CORE = new Color('#b4b4b4');
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

interface Cell { normal: Vector3; up: Vector3; slot: number | null; pentagon: boolean; brand?: boolean }
interface View { hovered: number | null; pressed: number | null; selected: number | null; brandSelected: boolean; dt: number }
interface Layer {
  group: Group;
  cells: Cell[];
  slotCells: number[];
  brandCell: number | null;
  pick(raycaster: Raycaster): number | null;
  update(view: View): void;
  dispose(): void;
}

function tangentUp(normal: Vector3) {
  const up = Y.clone().addScaledVector(normal, -normal.y);
  return up.lengthSq() < 1e-6 ? Z.clone() : up.normalize();
}

// Rotation that brings a cell to the front, facing the camera, with its label upright.
function facing(cell: Cell) {
  const right = new Vector3().crossVectors(cell.up, cell.normal);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, cell.up, cell.normal)).invert();
}

// Dual of an icosphere: one cell per icosphere vertex, its corners at the centres of the triangles around it.
function goldberg(detail: number) {
  const ico = new IcosahedronGeometry(1, detail);
  const position = ico.getAttribute('position');
  const vertices: Vector3[] = [];
  const lookup = new Map<string, number>();
  const triangles: number[][] = [];
  for (let i = 0; i < position.count; i += 3) {
    const triangle: number[] = [];
    for (let k = 0; k < 3; k++) {
      const v = new Vector3().fromBufferAttribute(position, i + k).normalize();
      const key = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      let index = lookup.get(key);
      if (index === undefined) { index = vertices.push(v) - 1; lookup.set(key, index); }
      triangle.push(index);
    }
    triangles.push(triangle);
  }
  ico.dispose();
  const centres = triangles.map(([a, b, c]) => new Vector3().add(vertices[a]).add(vertices[b]).add(vertices[c]).normalize());
  const around: number[][] = vertices.map(() => []);
  triangles.forEach((triangle, t) => triangle.forEach((v) => around[v].push(t)));
  return vertices.map((normal, v) => {
    const u = new Vector3().crossVectors(Math.abs(normal.y) < 0.9 ? Y : X, normal).normalize();
    const w = new Vector3().crossVectors(normal, u);
    const angle = (p: Vector3) => Math.atan2(p.dot(w), p.dot(u));
    const corners = around[v].map((t) => centres[t]).sort((a, b) => angle(a) - angle(b));
    return { normal, corners };
  });
}

// A flat-topped tile: the cell pulled in by `inset` to leave a seam, top on the plane at `top`, walls down to `bottom`.
function prism(normal: Vector3, corners: Vector3[], inset: number, top: number, bottom: number) {
  const ring = corners.map((corner) => new Vector3().lerpVectors(normal, corner, inset));
  const upper = ring.map((p) => p.clone().multiplyScalar(top / p.dot(normal)));
  const lower = ring.map((p) => p.clone().multiplyScalar(bottom / p.dot(normal)));
  const centre = normal.clone().multiplyScalar(top);
  const positions: number[] = [];
  const push = (...points: Vector3[]) => points.forEach((p) => positions.push(p.x, p.y, p.z));
  const n = ring.length;
  for (let i = 0; i < n; i++) push(centre, upper[i], upper[(i + 1) % n]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    push(upper[i], lower[i], lower[j], upper[i], lower[j], upper[j]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.addGroup(0, n * 3, 0);
  geometry.addGroup(n * 3, n * 6, 1);
  return geometry;
}

// The brand on the pentagon nearest the front-top; slot 01 on the hexagon above it, the next ones clockwise around it,
// then outward by distance.
function assignSlots(cells: Cell[], count: number) {
  const anchor = new Vector3(0, 1, (1 + Math.sqrt(5)) / 2).normalize();
  let brand = -1;
  cells.forEach((cell, i) => {
    if (cell.pentagon && (brand < 0 || cell.normal.dot(anchor) > cells[brand].normal.dot(anchor))) brand = i;
  });
  const centre = cells[brand];
  centre.brand = true;
  const right = new Vector3().crossVectors(centre.up, centre.normal);
  const clock = (p: Vector3) => (Math.atan2(p.dot(right), p.dot(centre.up)) + Math.PI * 2) % (Math.PI * 2);
  const others = cells.map((cell, i) => ({ cell, i })).filter(({ i }) => i !== brand);
  others.sort((a, b) => b.cell.normal.dot(centre.normal) - a.cell.normal.dot(centre.normal));
  const ring = others.slice(0, 5).sort((a, b) => clock(a.cell.normal) - clock(b.cell.normal));
  const order = [...ring, ...others.slice(5)];
  const slotCells: number[] = [];
  order.slice(0, count).forEach(({ cell, i }, slot) => { cell.slot = slot; slotCells.push(i); });
  return { slotCells, brandCell: brand };
}

function brandTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d')!;
  context.strokeStyle = '#ffffff';
  context.lineWidth = 15;
  context.translate(128, 128);
  context.scale(1.15, 1.15);
  context.translate(-40, -40);
  context.stroke(new Path2D('M40 5v70M9.7 22.5l60.6 35M9.7 57.5l60.6-35'));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

// The title is the label: as large as fits, on two lines when one would be too small, with the number above it.
function labelTexture(slot: SphereSlot, color: string) {
  const S = 512, WIDTH = 380, MAX = 112, MIN_ONE_LINE = 84;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const font = (size: number) => `700 ${size}px 'Inter Variable', Arial, sans-serif`;
  const fit = (lines: string[]) => {
    context.font = font(100);
    const widest = Math.max(...lines.map((line) => context.measureText(line).width));
    return Math.min(MAX, Math.floor((100 * WIDTH) / widest));
  };
  let lines = [slot.name];
  let size = fit(lines);
  const words = slot.name.split(' ');
  if (size < MIN_ONE_LINE && words.length > 1) {
    const half = Math.ceil(words.length / 2);
    lines = [words.slice(0, half).join(' '), words.slice(half).join(' ')];
    size = fit(lines);
  }
  const leading = size * 0.98;
  const numberSize = 54;
  const block = numberSize + 22 + leading * (lines.length - 1) + size * 0.74;
  let y = (S - block) / 2 + numberSize * 0.74;
  context.font = `400 ${numberSize}px 'IBM Plex Mono', monospace`;
  context.globalAlpha = 0.85;
  context.fillText(slot.number, S / 2, y);
  context.globalAlpha = 1;
  context.font = font(size);
  y += 22 + size * 0.74;
  for (const line of lines) {
    context.fillText(line, S / 2, y);
    y += leading;
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function restColor(cell: Cell, slots: SphereSlot[]) {
  if (cell.brand) return ACCENT;
  if (cell.slot !== null) return slots[cell.slot].soon ? PAPER : INK;
  return TILE;
}

function buildTiles(slots: SphereSlot[]): Layer {
  const raw = goldberg(1);
  const cells: Cell[] = raw.map(({ normal, corners }) => ({ normal, up: tangentUp(normal), slot: null, pentagon: corners.length === 5 }));
  const { slotCells, brandCell } = assignSlots(cells, slots.length);
  const group = new Group();
  const side = new MeshLambertMaterial({ color: SIDE });
  const edgeMaterial = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.3 });
  const core = new Mesh(new SphereGeometry(0.86, 48, 32), new MeshLambertMaterial({ color: CORE }));
  group.add(core);
  const disposables: { dispose(): void }[] = [side, edgeMaterial, core.geometry, core.material];
  const meshes: Mesh[] = [];
  const tops: MeshLambertMaterial[] = [];
  const lifts = cells.map(() => 0);

  raw.forEach(({ normal, corners }, i) => {
    const cell = cells[i];
    const geometry = prism(normal, corners, 0.9, 1, 0.84);
    const top = new MeshLambertMaterial({ color: restColor(cell, slots).clone() });
    const mesh = new Mesh(geometry, [top, side]);
    mesh.userData.cell = i;
    const edges = new LineSegments(new EdgesGeometry(geometry, 25), edgeMaterial);
    mesh.add(edges);
    disposables.push(geometry, top, edges.geometry);
    if (cell.slot !== null || cell.brand) {
      const slot = cell.slot === null ? null : slots[cell.slot];
      const texture = slot ? labelTexture(slot, slot.soon ? '#101010' : '#ffffff') : brandTexture();
      const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
      const label = new Mesh(new PlaneGeometry(0.46, 0.46), material);
      label.position.copy(normal).multiplyScalar(1.004);
      label.lookAt(normal.clone().multiplyScalar(2));
      mesh.add(label);
      disposables.push(texture, material, label.geometry);
    }
    group.add(mesh);
    meshes.push(mesh);
    tops.push(top);
  });

  return {
    group, cells, slotCells, brandCell,
    pick(raycaster) {
      const hit = raycaster.intersectObjects(meshes, false)[0];
      return hit ? (hit.object.userData.cell as number) : null;
    },
    update({ hovered, pressed, selected, brandSelected, dt }) {
      const step = damp(0.22, dt);
      cells.forEach((cell, i) => {
        const isSelected = (selected !== null && cell.slot === selected) || (brandSelected && !!cell.brand);
        const isHovered = hovered === i;
        const lift = pressed === i ? -0.025 : isSelected ? 0.08 : isHovered ? (cell.slot !== null || cell.brand ? 0.05 : 0.02) : 0;
        lifts[i] = lerp(lifts[i], lift, step);
        meshes[i].position.copy(cell.normal).multiplyScalar(lifts[i]);
        let color = restColor(cell, slots);
        if (cell.slot !== null && (isSelected || isHovered)) color = ACCENT;
        else if (!cell.brand && isHovered) color = EMPTY_HOVER;
        tops[i].color.lerp(color, step);
      });
    },
    dispose() { disposables.forEach((item) => item.dispose()); },
  };
}

export function mountProjectSphere(host: HTMLElement, slots: SphereSlot[], options: Options = {}) {
  const { still = false } = options;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';

  const camera = new PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0, 0, 4.7);
  const scene = new Scene();
  scene.add(new AmbientLight(0xffffff, 2.2));
  const sun = new DirectionalLight(0xffffff, 1.5);
  sun.position.set(-2.5, 3, 4);
  scene.add(sun);
  const globe = new Group();
  scene.add(globe);

  const tiles = buildTiles(slots);
  const layer: Layer = tiles;
  globe.add(tiles.group);

  // At rest the brand faces front and the sphere sways a little, until it is first touched.
  const home = facing(tiles.cells[tiles.brandCell!]).premultiply(new Quaternion().setFromAxisAngle(X, -0.06));
  const swayY = new Quaternion(), swayX = new Quaternion();
  globe.quaternion.copy(home);

  const tip = document.createElement('div');
  tip.className = 'sphere-tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;

  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const pointer = { down: false, id: -1, startX: 0, startY: 0, lastX: 0, lastY: 0, lastT: 0, dragging: false, inside: false };
  const velocity = new Vector2();
  const state = {
    hovered: null as number | null, pressed: null as number | null, selected: options.initial ?? null,
    legend: null as number | null, target: null as Quaternion | null, last: performance.now(), visible: true,
    touched: false, start: performance.now(), brandSelected: false,
  };
  let frame = 0;

  function pickAt(event: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    ndc.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return layer.pick(raycaster);
  }

  function describe(cell: number | null) {
    if (cell === null) return null;
    const { slot, brand } = layer.cells[cell];
    if (slot !== null) return `${slots[slot].number} ${slots[slot].name}`;
    if (brand) return 'barp.me';
    return null;
  }

  function setHover(cell: number | null, event?: PointerEvent) {
    if (cell !== state.hovered) {
      state.hovered = cell;
      const slot = cell === null ? null : layer.cells[cell].slot;
      options.onHover?.(slot);
    }
    const text = describe(cell);
    tip.hidden = !text || !event;
    if (text && event) {
      const box = host.getBoundingClientRect();
      tip.textContent = text;
      tip.style.transform = `translate(${event.clientX - box.left + 14}px, ${event.clientY - box.top + 14}px)`;
    }
    const clickable = cell !== null && (layer.cells[cell].slot !== null || !!layer.cells[cell].brand);
    canvas.style.cursor = pointer.dragging ? 'grabbing' : clickable ? 'pointer' : 'grab';
  }

  function turnTo(target: Quaternion) {
    state.target = target;
    state.touched = true;
    velocity.set(0, 0);
    if (still) globe.quaternion.copy(target);
  }

  function select(slot: number) {
    state.selected = slot;
    state.brandSelected = false;
    turnTo(facing(layer.cells[layer.slotCells[slot]]));
  }

  function selectBrand() {
    state.selected = null;
    state.brandSelected = true;
    turnTo(home.clone());
  }

  function onPointerDown(event: PointerEvent) {
    if (pointer.down) return;
    pointer.down = true;
    pointer.id = event.pointerId;
    pointer.dragging = false;
    pointer.startX = pointer.lastX = event.clientX;
    pointer.startY = pointer.lastY = event.clientY;
    pointer.lastT = performance.now();
    velocity.set(0, 0);
    state.touched = true;
    state.pressed = pickAt(event);
    canvas.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    if (!pointer.down) {
      if (event.pointerType === 'mouse') setHover(pickAt(event), event);
      return;
    }
    if (event.pointerId !== pointer.id) return;
    const now = performance.now();
    const dx = event.clientX - pointer.lastX;
    const dy = event.clientY - pointer.lastY;
    if (!pointer.dragging && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 6) {
      pointer.dragging = true;
      state.pressed = null;
      state.target = null;
      setHover(null);
    }
    if (pointer.dragging) {
      const k = 3.4 / Math.max(1, canvas.clientHeight);
      globe.rotateOnWorldAxis(Y, dx * k);
      globe.rotateOnWorldAxis(X, dy * k);
      const dt = Math.max(1, now - pointer.lastT) / 1000;
      velocity.set((dx * k) / dt, (dy * k) / dt).clampLength(0, 6);
    }
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    pointer.lastT = now;
  }

  function onPointerUp(event: PointerEvent) {
    if (!pointer.down || event.pointerId !== pointer.id) return;
    pointer.down = false;
    if (performance.now() - pointer.lastT > 80) velocity.set(0, 0);
    if (!pointer.dragging && state.pressed !== null && pickAt(event) === state.pressed) {
      const { slot, brand } = layer.cells[state.pressed];
      if (slot !== null) { select(slot); options.onSelect?.(slot); }
      else if (brand) { selectBrand(); options.onBrand?.(); }
    }
    pointer.dragging = false;
    state.pressed = null;
    if (event.pointerType === 'mouse') setHover(pickAt(event), event);
  }

  function onPointerCancel() {
    pointer.down = false;
    pointer.dragging = false;
    state.pressed = null;
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerenter', () => { pointer.inside = true; });
  canvas.addEventListener('pointerleave', () => { pointer.inside = false; if (!pointer.down) setHover(null); });

  function resize() {
    const size = host.clientWidth;
    if (size) renderer.setSize(size, size, false);
  }
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - state.last) / 1000);
    state.last = now;
    if (!pointer.down) {
      if (state.target) {
        globe.quaternion.slerp(state.target, still ? 1 : damp(0.09, dt));
      } else {
        if (velocity.lengthSq() > 1e-6) {
          globe.rotateOnWorldAxis(Y, velocity.x * dt);
          globe.rotateOnWorldAxis(X, velocity.y * dt);
          velocity.multiplyScalar(1 - damp(0.05, dt));
        }
        if (!still && !state.touched) {
          const t = (now - state.start) / 1000;
          swayY.setFromAxisAngle(Y, Math.sin(t * 0.4) * 0.38);
          swayX.setFromAxisAngle(X, Math.sin(t * 0.29) * 0.1);
          globe.quaternion.copy(home).premultiply(swayX).premultiply(swayY);
        }
      }
    }
    const hovered = state.legend !== null ? layer.slotCells[state.legend] : state.hovered;
    layer.update({ hovered, pressed: state.pressed, selected: state.selected, brandSelected: state.brandSelected, dt: still ? 1 : dt });
    renderer.render(scene, camera);
  }

  const stopWatching = watchVisibility(host, (visible) => {
    if (visible === state.visible) return;
    state.visible = visible;
    cancelAnimationFrame(frame);
    if (visible) { state.last = performance.now(); frame = requestAnimationFrame(tick); }
  });

  host.append(canvas, tip);
  resize();
  host.classList.add('is-ready');
  frame = requestAnimationFrame(tick);

  return {
    select,
    selectBrand,
    highlight(slot: number | null) { state.legend = slot; },
    destroy() {
      cancelAnimationFrame(frame);
      stopWatching();
      resizer.disconnect();
      layer.dispose();
      renderer.dispose();
      canvas.remove();
      tip.remove();
      host.classList.remove('is-ready');
    },
  };
}

export type ProjectSphere = ReturnType<typeof mountProjectSphere>;
