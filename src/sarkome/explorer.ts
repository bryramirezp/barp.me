/**
 * Walking PrimeKG by hand.
 *
 * The other page tells one story about one disease. This one makes no argument:
 * it opens any of the 129,375 nodes, draws what it is attached to, and lets you
 * keep going. Everything on screen is read live from the graph — 8,100,498
 * edges in Cloudflare D1 — so nothing here was chosen in advance.
 *
 * The layout is deliberately not a force simulation. Neighbours are grouped
 * into a wedge per relation, because the question a biomedical graph answers is
 * almost never "what is near this" but "what is near this, and *how*". A spring
 * layout would mix the relations together and lose exactly that.
 */
import { t, type Lang, type Key } from './i18n';

const API = 'https://primekg.caracara-plancus.workers.dev';

type Hit = { id: number; name: string; kind: string; deg: number };
type Group = { rel: string; n: number };
type Ring = Hit & { rel: string };
type Around = {
  node: Hit & { ref: string | null; src: string | null };
  groups: Group[];
  nodes: Ring[];
  links: [number, number, string][];
  shown: number;
};

/* ---------- the palette ----------
 * One colour per kind of thing, held steady across both pages so a drug is
 * always the same grey-blue whichever way you arrived at it. */
const KIND: Record<string, string> = {
  disease: '#ed4e22',
  'gene/protein': '#eef1f6',
  drug: '#9aa4b4',
  'effect/phenotype': '#ffb46b',
  biological_process: '#5c8d89',
  molecular_function: '#7a9e7e',
  cellular_component: '#486a8f',
  exposure: '#b06a8a',
  pathway: '#8f7bbd',
  anatomy: '#c2a25a',
};
const kindColour = (k: string) => KIND[k] ?? '#6b7586';

type Drawn = {
  id: number; name: string; kind: string; deg: number; rel: string;
  x: number; y: number; tx: number; ty: number; r: number; born: number;
};

let lang: Lang = 'en';
let data: Around | null = null;
let drawn: Drawn[] = [];
let links: [number, number, string][] = [];
let centre: Drawn | null = null;
let hover: Drawn | null = null;
let relFilter: string | null = null;
let trail: Hit[] = [];
let hits: Hit[] = [];
let facets: { kind: string; n: number }[] = [];
let kindFilter: string | null = null;
let cursor = -1;
let busy = false;

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const canvas = $<HTMLCanvasElement>('#graph');
const ctx = canvas.getContext('2d')!;
const tip = $<HTMLDivElement>('#tip');
const box = $<HTMLInputElement>('#q');
const list = $<HTMLUListElement>('#hits');
const facetBar = $<HTMLDivElement>('#facets');
const panel = $<HTMLDivElement>('#panel');
const trailBar = $<HTMLDivElement>('#trail');
const note = $<HTMLParagraphElement>('#note');

const nf = () => new Intl.NumberFormat(lang === 'es' ? 'es-CL' : 'en-US');
const fmt = (n: number) => nf().format(n);
const say = (k: Key | '', v?: Record<string, string>) => {
  note.textContent = k ? t(lang, k, v) : '';
  note.hidden = !k;
};


/** The two ways a request can fail that the reader should be told apart. */
const why = (e: unknown): Key =>
  typeof e === 'string' && /daily row read limit|exceeded/i.test(e) ? 'overLimit' : 'offline';

/* ---------- geometry ---------- */

let w = 0, h = 0, dpr = 1;
function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  w = r.width; h = r.height;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (data) place();
}

/**
 * One wedge per relation, sized by how many of that relation are drawn, and a
 * node's distance from the centre set by its own degree: the well-connected sit
 * further out, where there is room for them to be hubs in their own right.
 */
function place() {
  if (!data) return;
  const cx = w / 2, cy = h / 2;
  const span = Math.min(w, h) * 0.42;
  const now = performance.now();

  const show = relFilter ? data.nodes.filter((n) => n.rel === relFilter) : data.nodes;
  const byRel = new Map<string, Ring[]>();
  for (const n of show) byRel.set(n.rel, [...(byRel.get(n.rel) ?? []), n]);

  const old = new Map(drawn.map((d) => [d.id, d]));
  drawn = [];
  const rels = [...byRel.keys()];
  const total = show.length || 1;
  const gap = 0.12; // a sliver of blank between wedges, so the groups read apart
  let a0 = -Math.PI / 2;

  const maxDeg = Math.max(...show.map((n) => n.deg), 1);
  for (const rel of rels) {
    const group = byRel.get(rel)!;
    const arc = (group.length / total) * (Math.PI * 2);
    group.forEach((n, i) => {
      // Spread within the wedge, leaving the gap at both ends — except when
      // there is only one relation and the wedge is the whole circle, where
      // placing the last node at the end would put it back on the first.
      const f =
        group.length === 1 ? 0.5 : rels.length === 1 ? i / group.length : i / (group.length - 1);
      const a = a0 + gap / 2 + f * Math.max(arc - gap, 0.001);
      // a log scale, because degree spans 1 to 17,355 and a linear one would
      // pile everything that matters onto the same circle
      const pull = Math.log(n.deg + 1) / Math.log(maxDeg + 1);
      const r = span * (0.42 + pull * 0.58);
      const was = old.get(n.id);
      drawn.push({
        ...n,
        tx: cx + Math.cos(a) * r,
        ty: cy + Math.sin(a) * r,
        x: was?.x ?? cx, y: was?.y ?? cy,
        r: (show.length > 60 ? 2.4 : 3) + Math.min(Math.log(n.deg + 1) * (show.length > 60 ? 0.8 : 1.1), 7),
        born: was ? was.born : now,
      });
    });
    a0 += arc;
  }

  // Two nodes in neighbouring wedges with the same degree land on top of each
  // other — "soft tissue sarcoma" the disease and "Soft tissue sarcoma" the
  // phenotype, say. A few relaxation passes push overlapping pairs apart along
  // the line between them, which is enough without turning this into a
  // simulation that would scramble the wedges.
  let before = { x: 0, y: 0 };
  for (const d of drawn) { before.x += d.tx / drawn.length; before.y += d.ty / drawn.length; }

  // The breathing room has to shrink as the ring fills, or ninety nodes push
  // each other off the canvas trying to keep a gap meant for nine.
  const air = Math.max(2.5, 10 - drawn.length / 14);
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < drawn.length; i++) {
      for (let j = i + 1; j < drawn.length; j++) {
        const a = drawn[i], b = drawn[j];
        const dx = b.tx - a.tx, dy = b.ty - a.ty;
        const want = a.r + b.r + air;
        const dist = Math.hypot(dx, dy) || 0.01;
        if (dist >= want) continue;
        const push = (want - dist) / 2;
        const ux = dx / dist, uy = dy / dist;
        a.tx -= ux * push; a.ty -= uy * push;
        b.tx += ux * push; b.ty += uy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }

  // Separation drifts the cloud; undo exactly that drift and nothing more.
  // Centring the cloud on the canvas instead would drag a lopsided
  // neighbourhood — two drugs on one side, say — in on top of the centre node.
  if (drawn.length) {
    let mx = 0, my = 0;
    for (const d of drawn) { mx += d.tx; my += d.ty; }
    const ox = before.x - mx / drawn.length, oy = before.y - my / drawn.length;
    for (const d of drawn) { d.tx += ox; d.ty += oy; }
  }

  const at = new Map(data.nodes.map((n, i) => [i, n.id]));
  const idx = new Map(drawn.map((d, i) => [d.id, i]));
  links = [];
  for (const [a, b, rel] of data.links) {
    const ia = idx.get(at.get(a)!), ib = idx.get(at.get(b)!);
    if (ia !== undefined && ib !== undefined) links.push([ia, ib, rel]);
  }

  const c = data.node;
  centre = {
    ...c, rel: '', x: cx, y: cy, tx: cx, ty: cy,
    r: 7 + Math.min(Math.log(c.deg + 1), 6), born: now,
  };
}

/* ---------- drawing ---------- */

function frame() {
  ctx.clearRect(0, 0, w, h);
  if (!centre) { requestAnimationFrame(frame); return; }

  for (const d of drawn) { d.x += (d.tx - d.x) * 0.12; d.y += (d.ty - d.y) * 0.12; }

  // links among the neighbours first, so nodes sit on top of them
  // A thousand lines at the opacity that suits twenty is a grey fog. The
  // weight drops as the mesh thickens, so density reads as texture rather than
  // as a smudge — and a hovered node pulls its own lines back out of it.
  ctx.lineWidth = 1;
  const mesh = Math.max(0.025, Math.min(0.09, 14 / (links.length || 1)));
  for (const [a, b] of links) {
    const p = drawn[a], qd = drawn[b];
    if (!p || !qd) continue;
    const lit = hover && (hover === p || hover === qd);
    ctx.strokeStyle = lit ? 'rgba(237,78,34,0.6)' : `rgba(255,255,255,${mesh})`;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(qd.x, qd.y); ctx.stroke();
  }

  // spokes from the centre
  const spoke = Math.max(0.05, Math.min(0.16, 6 / (drawn.length || 1)));
  for (const d of drawn) {
    ctx.strokeStyle = hover === d ? 'rgba(237,78,34,0.75)' : `rgba(255,255,255,${spoke})`;
    ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(d.x, d.y); ctx.stroke();
  }

  for (const d of drawn) {
    ctx.fillStyle = kindColour(d.kind);
    ctx.globalAlpha = hover && hover !== d ? 0.45 : 1;
    ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = kindColour(centre.kind);
  ctx.beginPath(); ctx.arc(centre.x, centre.y, centre.r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();

  // Names only where they can be read. Two labels on top of each other are
  // worse than one label and a dot, so a name is dropped the moment its box
  // touches one already written; a crowded ring says more as a shape anyway.
  ctx.textAlign = 'center';
  const taken: [number, number, number, number][] = [];
  const fits = (x: number, y: number, tw: number) => {
    const b: [number, number, number, number] = [x - tw / 2 - 2, y - 9, x + tw / 2 + 2, y + 3];
    if (taken.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3])) return false;
    taken.push(b);
    return true;
  };

  // the centre's own name is written first, so it is the one that survives
  ctx.font = '12px "IBM Plex Mono", monospace';
  const cname = short(centre.name);
  const cw = ctx.measureText(cname).width;
  const cy = centre.y - centre.r - 10;
  ctx.fillStyle = 'rgba(5,7,13,0.85)';
  ctx.fillRect(centre.x - cw / 2 - 5, cy - 11, cw + 10, 15);
  ctx.fillStyle = '#fff';
  ctx.fillText(cname, centre.x, cy);
  fits(centre.x, cy, cw + 8);

  ctx.font = '11px "IBM Plex Mono", monospace';
  const named = drawn.length <= 34 ? drawn : hover ? [hover] : [];
  for (const d of named) {
    const a = Math.atan2(d.y - centre.y, d.x - centre.x);
    const cos = Math.cos(a);
    // A centred label sits half on top of its own dot. Pushing it to whichever
    // side the node faces keeps the name clear of the node and of the spoke.
    let side = cos > 0.25 ? 1 : cos < -0.25 ? -1 : 0;
    const label = short(d.name);
    const tw = ctx.measureText(label).width;
    // a name that would run off the canvas goes on the node's other side
    if (side === 1 && d.x + d.r + 7 + tw > w - 4) side = -1;
    else if (side === -1 && d.x - d.r - 7 - tw < 4) side = 1;
    const x = d.x + (side === 0 ? 0 : side * (d.r + 7));
    const y = d.y + (side === 0 ? Math.sign(Math.sin(a) || 1) * (d.r + 12) : 4);
    // centre of the box, which is where the overlap test wants it
    const mid = side === 0 ? x : x + (side * tw) / 2;
    if (d !== hover && !fits(mid, y, tw)) continue;
    ctx.textAlign = side === 1 ? 'left' : side === -1 ? 'right' : 'center';
    ctx.fillStyle = d === hover ? '#fff' : '#cdd4df';
    ctx.fillText(label, x, y);
  }
  ctx.textAlign = 'center';

  requestAnimationFrame(frame);
}

const short = (s: string) => (s.length > 26 ? s.slice(0, 25) + '…' : s);

/* ---------- the panel ---------- */

function renderPanel() {
  if (!data) { panel.innerHTML = ''; return; }
  const n = data.node;
  const ref = n.src && n.ref ? `${n.src} ${n.ref}` : '';
  const rows = data.groups
    .map(
      (g) => `<button class="rel${relFilter === g.rel ? ' on' : ''}" data-rel="${esc(g.rel)}">
                 <span>${esc(g.rel)}</span><b>${fmt(g.n)}</b></button>`,
    )
    .join('');
  panel.innerHTML = `
    <p class="eyebrow" style="color:${kindColour(n.kind)}">${esc(n.kind)}</p>
    <h2>${esc(n.name)}</h2>
    <p class="meta">${t(lang, 'linksHere', { n: fmt(n.deg) })}${ref ? ` · ${esc(ref)}` : ''}</p>
    <div class="rels">${rows}</div>
    <p class="meta">${t(lang, 'drawingOf', { n: fmt(drawn.length), m: fmt(n.deg) })}</p>`;
  for (const b of panel.querySelectorAll<HTMLButtonElement>('.rel')) {
    b.addEventListener('click', () => {
      relFilter = relFilter === b.dataset.rel ? null : b.dataset.rel!;
      place();
      renderPanel();
    });
  }
}

function renderTrail() {
  trailBar.innerHTML = trail
    .map((n, i) => `<button data-i="${i}">${esc(short(n.name))}</button>`)
    .join('<span aria-hidden="true">›</span>');
  for (const b of trailBar.querySelectorAll<HTMLButtonElement>('button')) {
    b.addEventListener('click', () => {
      const i = Number(b.dataset.i);
      const target = trail[i];
      trail = trail.slice(0, i);
      void open(target.id);
    });
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/* ---------- loading ---------- */

async function open(id: number, remember = true) {
  if (busy) return;
  busy = true;
  say('opening');
  try {
    const r = await fetch(`${API}/around/${id}?cap=140`);
    const next = (await r.json()) as Around & { error?: string };
    if (next.error) { say(why(next.error)); return; }
    if (!r.ok) throw new Error(String(r.status));
    if (remember && data) trail = [...trail, data.node].slice(-8);
    data = next;
    relFilter = null;
    place();
    renderPanel();
    renderTrail();
    say(next.shown < next.node.deg ? 'partial' : '');
    history.replaceState(null, '', `#${id}`);
  } catch {
    say('offline');
  } finally {
    busy = false;
  }
}

/* ---------- search ---------- */

function renderHits() {
  facetBar.innerHTML = facets.length
    ? facets
        .map(
          (f) =>
            `<button class="chip${kindFilter === f.kind ? ' on' : ''}" data-kind="${esc(f.kind)}">
               <i style="background:${kindColour(f.kind)}"></i>${esc(f.kind)} <b>${fmt(f.n)}</b></button>`,
        )
        .join('')
    : '';
  for (const b of facetBar.querySelectorAll<HTMLButtonElement>('.chip')) {
    b.addEventListener('click', () => {
      kindFilter = kindFilter === b.dataset.kind ? null : b.dataset.kind!;
      void search(box.value, true);
    });
  }
  list.innerHTML = hits
    .map(
      (hT, i) => `<li><button data-id="${hT.id}" class="${i === cursor ? 'on' : ''}">
          <i style="background:${kindColour(hT.kind)}"></i>
          <span class="nm">${esc(hT.name)}</span>
          <span class="dg">${fmt(hT.deg)}</span></button></li>`,
    )
    .join('');
  for (const b of list.querySelectorAll<HTMLButtonElement>('button')) {
    b.addEventListener('click', () => {
      hits = []; cursor = -1; renderHits();
      box.value = '';
      void open(Number(b.dataset.id));
    });
  }
}

let typing: number | undefined;
async function search(term: string, now = false) {
  const q = term.trim();
  window.clearTimeout(typing);
  if (q.length < 2) { hits = []; facets = []; cursor = -1; renderHits(); return; }
  const run = async () => {
    try {
      const url =
        `${API}/search?limit=25&q=${encodeURIComponent(q)}` +
        (kindFilter ? `&kind=${encodeURIComponent(kindFilter)}` : '');
      const r = await fetch(url);
      const d = (await r.json()) as {
        results: Hit[]; kinds: { kind: string; n: number }[]; error?: string;
      };
      if (d.error) { say(why(d.error)); return; }
      hits = d.results ?? [];
      facets = d.kinds ?? [];
      cursor = hits.length ? 0 : -1;
      renderHits();
      say('');
    } catch {
      say('offline');
    }
  };
  if (now) return run();
  typing = window.setTimeout(run, 200);
}

/* ---------- events ---------- */

box.addEventListener('input', () => void search(box.value));
for (const b of document.querySelectorAll<HTMLButtonElement>('.eg')) {
  b.addEventListener('click', () => {
    box.value = b.dataset.q!;
    box.focus();
    void search(box.value, true);
  });
}
box.addEventListener('keydown', (e) => {
  if (!hits.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    cursor = (cursor + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
    renderHits();
  } else if (e.key === 'Enter' && cursor >= 0) {
    e.preventDefault();
    const pick = hits[cursor];
    hits = []; cursor = -1; renderHits();
    box.value = '';
    void open(pick.id);
  } else if (e.key === 'Escape') {
    hits = []; cursor = -1; renderHits();
  }
});

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  let best: Drawn | null = null, bd = 16 * 16;
  for (const d of drawn) {
    const dx = d.x - x, dy = d.y - y, q = dx * dx + dy * dy;
    if (q < bd) { bd = q; best = d; }
  }
  hover = best;
  canvas.style.cursor = best ? 'pointer' : 'default';
  if (best) {
    tip.textContent = `${best.name} · ${best.kind} · ${t(lang, 'viaRel', { r: best.rel })} · ${fmt(best.deg)}`;
    tip.classList.add('on');
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.transform = `translate(${Math.min(Math.max(x - tw / 2, 6), r.width - tw - 6)}px, ${Math.max(y - th - 14, 6)}px)`;
  } else tip.classList.remove('on');
});
canvas.addEventListener('pointerleave', () => { hover = null; tip.classList.remove('on'); });
canvas.addEventListener('click', () => { if (hover) void open(hover.id); });

$('#language').addEventListener('click', () => {
  lang = lang === 'en' ? 'es' : 'en';
  try { localStorage.setItem('barp-lang', lang); } catch { /* private mode */ }
  renderStatic();
  renderPanel();
  renderHits();
});

function renderStatic() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    el.textContent = t(lang, el.dataset.i18n as Key);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-lang]')) {
    el.hidden = el.dataset.lang !== lang;
  }
  box.placeholder = t(lang, 'searchPlaceholder');
  document.documentElement.lang = lang;
}

const about = $<HTMLDialogElement>('#about');
$('#about-open').addEventListener('click', () => about.showModal());
$('#about-close').addEventListener('click', () => about.close());
window.addEventListener('resize', resize);

/* ---------- start ---------- */

try {
  const saved = localStorage.getItem('barp-lang');
  if (saved === 'es' || saved === 'en') lang = saved;
  else if (navigator.language?.startsWith('es')) lang = 'es';
} catch { /* private mode */ }

renderStatic();
resize();
frame();
// Alveolar soft part sarcoma unless the address names another node: the page
// should open on the disease this whole project was built for.
void open(Number(location.hash.slice(1)) || 28582, false);
