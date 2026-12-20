/**
 * Sarkome — walking outward from a rare disease in PrimeKG.
 *
 * The data is extracted straight from kg.csv (Harvard Dataverse file 6180620):
 * for each disease, the genes associated with it, the proteins those genes touch,
 * the drugs pointed at those proteins, and what each drug is approved for.
 * Nothing here is generated; every count is a count of rows in that file.
 */
import raw from './data.json';
import { t, type Lang, type Key } from './i18n';

type Drug = { n: string; k: string; for: string[] };
type Hop2 = { p: string; via: string[]; drugs: Drug[] };
type Disease = {
  name: string;
  degree: number;
  geneCount: number;
  /** how many of those genes the walk actually followed; the rest are capped off */
  geneShown?: number;
  genes: string[];
  phenotypes: string[];
  parents: string[];
  parentDrugs: Record<string, string[]>;
  ownDrugs: string[];
  directDrugs: string[];
  directDrugCount: number;
  partnerCount: number;
  hop2ProteinCount: number;
  hop2DrugCount: number;
  oncologyHits: string[];
  hop2: Hop2[];
  partners: Record<string, string[]>;
};

const DATA = raw as unknown as { source: string; diseases: Record<string, Disease> };

const LABELS: Record<string, { en: string; es: string }> = {
  asps: { en: 'Alveolar soft part sarcoma', es: 'Sarcoma alveolar de partes blandas' },
  ewing: { en: 'Ewing sarcoma', es: 'Sarcoma de Ewing' },
  synovial: { en: 'Synovial sarcoma', es: 'Sarcoma sinovial' },
  leiomyosarcoma: { en: 'Leiomyosarcoma', es: 'Leiomiosarcoma' },
  breast: { en: 'Breast cancer', es: 'Cáncer de mama' },
};

const STEPS = 6;
const MAX_DRAWN = { gene: 60, protein: 240, drug: 320 };

const COLOUR = {
  disease: '#ed4e22',
  gene: '#eef1f6',
  protein: '#6b7586',
  drug: '#9aa4b4',
  hit: '#ffb46b',
  pheno: '#3d4553',
};

type Kind = 'disease' | 'gene' | 'protein' | 'drug' | 'hit' | 'pheno';
type Node = {
  id: string; label: string; kind: Kind; ring: number;
  a: number; r: number; x: number; y: number; born: number; sub?: string;
};
type Edge = { a: Node; b: Node; born: number; strong: boolean };

let lang: Lang = 'en';
let key = 'asps';
let step = 0;
let nodes: Node[] = [];
let edges: Edge[] = [];
let hover: Node | null = null;

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const canvas = $<HTMLCanvasElement>('#graph');
const ctx = canvas.getContext('2d')!;
const tip = $<HTMLDivElement>('#tip');
const select = $<HTMLSelectElement>('#disease');
const go = $<HTMLButtonElement>('#go');

const d = () => DATA.diseases[key];
const nf = () => new Intl.NumberFormat(lang === 'es' ? 'es-CL' : 'en-US');
const fmt = (n: number) => nf().format(n);
// The five curated diseases have hand-written names in both languages; anything
// found in the live graph carries PrimeKG's own name, which has no translation.
const label = (k: string) => LABELS[k]?.[lang] ?? DATA.diseases[k]?.name ?? k;

/* ---------- building the rings ---------- */

function place(list: { id: string; label: string; kind: Kind; sub?: string }[], ring: number, r: number, born: number, offset = 0) {
  const out: Node[] = [];
  const n = Math.max(list.length, 1);
  list.forEach((item, i) => {
    const a = offset + (i / n) * Math.PI * 2;
    out.push({ ...item, ring, a, r, x: 0, y: 0, born });
  });
  return out;
}

function build() {
  const dis = d();
  nodes = [];
  edges = [];
  const now = performance.now();

  const centre: Node = {
    id: '@disease', label: label(key), kind: 'disease', ring: 0,
    a: 0, r: 0, x: 0, y: 0, born: now,
  };
  nodes.push(centre);
  if (step === 0) return;

  // Ring 1 — genes, phenotypes, the family
  const genes = dis.genes.slice(0, MAX_DRAWN.gene);
  const ring1 = [
    ...genes.map((g) => ({ id: 'g:' + g, label: g, kind: 'gene' as Kind })),
    ...dis.phenotypes.slice(0, 10).map((p) => ({ id: 'p:' + p, label: p, kind: 'pheno' as Kind })),
    ...dis.parents.slice(0, 8).map((p) => ({ id: 'd:' + p, label: p, kind: 'pheno' as Kind })),
  ];
  const r1 = place(ring1, 1, 0.3, now, -Math.PI / 2);
  nodes.push(...r1);
  for (const n of r1) edges.push({ a: centre, b: n, born: now, strong: n.kind === 'gene' });
  if (step <= 2) return;

  // Ring 2 — every protein those genes touch, drugged or not
  const withDrugs = new Map<string, Hop2>();
  for (const h of dis.hop2) withDrugs.set(h.p, h);
  const via = new Map<string, string[]>();
  for (const [g, list] of Object.entries(dis.partners ?? {})) {
    for (const p of list) via.set(p, [...(via.get(p) ?? []), g]);
  }
  // the ones carrying a drug first, so a cap never hides the interesting half
  const proteins = [...via.keys()]
    .sort((a, b) => Number(withDrugs.has(b)) - Number(withDrugs.has(a)))
    .slice(0, MAX_DRAWN.protein);
  const r2 = place(
    proteins.map((p) => ({
      id: 'q:' + p, label: p, kind: 'protein' as Kind,
      sub: t(lang, 'via') + ' ' + (via.get(p) ?? []).join(', '),
    })),
    2, 0.6, now, -Math.PI / 2,
  );
  nodes.push(...r2);
  const geneNode = new Map(r1.filter((n) => n.kind === 'gene').map((n) => [n.label, n]));
  r2.forEach((n, i) => {
    for (const g of via.get(proteins[i]) ?? []) {
      const gn = geneNode.get(g);
      if (gn) edges.push({ a: gn, b: n, born: now, strong: false });
    }
  });
  if (step <= 3) return;

  // Ring 3 — the drugs on those proteins
  const hits = new Set(dis.oncologyHits);
  const seen = new Set<string>();
  const drugOf: { id: string; label: string; kind: Kind; sub?: string; from: Node }[] = [];
  r2.forEach((pn, i) => {
    for (const dr of withDrugs.get(proteins[i])?.drugs ?? []) {
      const id = 'x:' + dr.n;
      if (seen.has(id)) continue;
      seen.add(id);
      drugOf.push({
        id, label: dr.n,
        kind: hits.has(dr.n) ? 'hit' : 'drug',
        sub: dr.for.length ? t(lang, 'approvedFor') + ' ' + dr.for.slice(0, 3).join(', ') : t(lang, 'nothing'),
        from: pn,
      });
      if (drugOf.length >= MAX_DRAWN.drug) return;
    }
  });
  // Spread the cancer drugs evenly around the ring: clustered, their names collide.
  const hitList = drugOf.filter((x) => x.kind === 'hit');
  const rest = drugOf.filter((x) => x.kind !== 'hit');
  const spread: typeof drugOf = [];
  const every = hitList.length ? Math.floor(drugOf.length / hitList.length) : 0;
  let hi = 0;
  for (let i = 0; i < drugOf.length; i++) {
    if (every && hi < hitList.length && i % every === 0) spread.push(hitList[hi++]);
    else if (rest.length) spread.push(rest.shift()!);
  }
  while (hi < hitList.length) spread.push(hitList[hi++]);
  const r3 = place(spread, 3, 0.9, now, -Math.PI / 2);
  drugOf.length = 0;
  drugOf.push(...spread);
  nodes.push(...r3);
  r3.forEach((n, i) => edges.push({ a: drugOf[i].from, b: n, born: now, strong: n.kind === 'hit' }));
}

/* ---------- drawing ---------- */

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function layout() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const cx = w / 2, cy = h / 2;
  const R = Math.min(w, h) / 2 - 46;
  for (const n of nodes) {
    n.x = cx + Math.cos(n.a) * n.r * R;
    n.y = cy + Math.sin(n.a) * n.r * R;
  }
}

const ease = (p: number) => 1 - Math.pow(1 - Math.min(Math.max(p, 0), 1), 3);
const age = (born: number, now: number) => ease((now - born) / 620);

function radius(n: Node) {
  if (n.kind === 'disease') return 11;
  if (n.kind === 'gene') return 6;
  if (n.kind === 'hit') return 5.5;
  if (n.kind === 'protein') return 3.2;
  if (n.kind === 'pheno') return 3;
  return 2.6;
}

function draw(now: number) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  layout();

  // rings, faint
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 46;
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (const r of [0.3, 0.6, 0.9]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * R, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const e of edges) {
    const p = age(e.born, now);
    if (p <= 0) continue;
    ctx.strokeStyle = e.strong ? `rgba(255,180,107,${0.4 * p})` : `rgba(255,255,255,${0.09 * p})`;
    ctx.lineWidth = e.strong ? 1.1 : 0.7;
    ctx.beginPath();
    ctx.moveTo(e.a.x, e.a.y);
    ctx.lineTo(e.a.x + (e.b.x - e.a.x) * p, e.a.y + (e.b.y - e.a.y) * p);
    ctx.stroke();
  }

  for (const n of nodes) {
    const p = age(n.born, now);
    if (p <= 0) continue;
    const r = radius(n) * (0.4 + 0.6 * p);
    ctx.globalAlpha = p;
    ctx.fillStyle = COLOUR[n.kind];
    ctx.beginPath();
    ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
    ctx.fill();
    if (n === hover) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // names: the centre, the genes, and the cancer drugs
  ctx.font = '11px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  // Names only where they can be read: a crowded ring says more as a shape.
  const nameGenes = nodes.filter((n) => n.kind === 'gene').length <= 14;
  const nameHits = nodes.filter((n) => n.kind === 'hit').length <= 16;
  for (const n of nodes) {
    if (n.kind !== 'disease' && n.kind !== 'gene' && n.kind !== 'hit') continue;
    if (n.kind === 'gene' && !nameGenes) continue;
    if (n.kind === 'hit' && !nameHits) continue;
    const p = age(n.born, now);
    if (p < 0.5) continue;
    ctx.globalAlpha = (p - 0.5) * 2;
    ctx.fillStyle = n.kind === 'hit' ? COLOUR.hit : n.kind === 'disease' ? '#fff' : '#cdd4df';
    if (n.kind === 'disease') { ctx.globalAlpha = 1; continue; }
    // push the name outward along the node's own spoke, so ring 3 never writes over ring 2
    const out = radius(n) + 9;
    ctx.fillText(n.label, n.x + Math.cos(n.a) * out, n.y + Math.sin(n.a) * out + 4);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'start';
}

function loop() {
  const now = performance.now();
  draw(now);
  requestAnimationFrame(loop);
}

/* ---------- the left column ---------- */

function stepCopy(i: number): { title: string; body: string } {
  const dis = d();
  const isAsps = key === 'asps';
  const v = {
    disease: label(key),
    edges: fmt(dis.degree),
    genes: fmt(dis.geneCount),
    // Agreement differs by language: English plural "genes" takes a bare verb,
    // Spanish "gen" pluralises to "genes" and the verb follows the subject.
    genesP: dis.geneCount === 1 ? '' : lang === 'es' ? 'es' : 's',
    genesV: dis.geneCount === 1 ? (lang === 'es' ? '' : 'es') : lang === 'es' ? 'n' : '',
    genesA: dis.geneCount === 1 ? '' : 's',
    phenos: fmt(dis.phenotypes.length),
    phenosP: dis.phenotypes.length === 1 ? '' : 's',
    partners: fmt(dis.partnerCount),
    hop2Proteins: fmt(dis.hop2ProteinCount),
    hop2Drugs: fmt(dis.hop2DrugCount),
    hits: fmt(dis.oncologyHits.length),
    // Some PrimeKG drug names are whole IUPAC strings; a few short ones read better.
    directDrugs: dis.directDrugCount === 0
      ? t(lang, 's2Empty')
      : (() => {
          const short = dis.directDrugs.filter((n) => n.length <= 24).slice(0, 4);
          const named = short.length ? short.join(', ') : dis.directDrugs[0];
          const rest = dis.directDrugCount - (short.length || 1);
          return named + (rest > 0 ? ' ' + t(lang, 'andMore', { n: fmt(rest) }) : '');
        })(),
  };
  const special = (base: Key, asps: Key) => t(lang, isAsps ? asps : base, v);
  switch (i) {
    case 0: return { title: t(lang, 's0Title'), body: t(lang, 's0Body', v) };
    case 1: return { title: t(lang, 's1Title'), body: special('s1Body', 's1BodyAsps') };
    case 2: return { title: t(lang, 's2Title'), body: special('s2Body', 's2BodyAsps') };
    case 3: return { title: t(lang, 's3Title'), body: t(lang, 's3Body', v) };
    case 4:
      return dis.hop2DrugCount === 0
        ? { title: t(lang, 's4Title'), body: t(lang, 's4BodyNone', v) }
        : { title: t(lang, 's4Title'), body: t(lang, 's4Body', v) };
    default:
      return dis.hop2DrugCount === 0
        ? { title: t(lang, 's5Title'), body: t(lang, 's5BodyNone', v) }
        : { title: t(lang, 's5Title'), body: special('s5Body', 's5BodyAsps') };
  }
}

function renderSteps() {
  const host = $('#steps');
  host.innerHTML = '';
  for (let i = 0; i < STEPS; i++) {
    const c = stepCopy(i);
    const el = document.createElement('div');
    el.className = 'step';
    el.dataset.state = i < step ? 'seen' : i === step ? 'now' : 'pending';
    el.innerHTML =
      `<span class="step-n">${String(i).padStart(2, '0')}</span>` +
      `<div><h3></h3><p></p></div>`;
    el.querySelector('h3')!.textContent = c.title;
    el.querySelector('p')!.textContent = c.body;
    host.append(el);
  }
  host.querySelector<HTMLElement>('.step[data-state="now"]')
    ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderLists() {
  const dis = d();
  const host = $('#lists');
  host.innerHTML = '';
  if (step < 5) return;

  const hits = new Set(dis.oncologyHits);
  const byDrug = new Map<string, { via: Set<string>; for: string[] }>();
  for (const h of dis.hop2) {
    for (const dr of h.drugs) {
      if (!hits.has(dr.n)) continue;
      const e = byDrug.get(dr.n) ?? { via: new Set<string>(), for: dr.for };
      e.via.add(h.p);
      byDrug.set(dr.n, e);
    }
  }

  const hitBox = document.createElement('div');
  hitBox.className = 'list';
  const h4 = document.createElement('h4');
  h4.textContent = t(lang, 'hitsTitle');
  hitBox.append(h4);
  for (const [name, info] of [...byDrug].slice(0, 12)) {
    const row = document.createElement('div');
    row.className = 'hit';
    const b = document.createElement('b');
    b.textContent = name;
    const s1 = document.createElement('span');
    s1.textContent = `${t(lang, 'via')} ${[...info.via].slice(0, 4).join(', ')}`;
    const s2 = document.createElement('span');
    s2.textContent = `${t(lang, 'approvedFor')} ${info.for.slice(0, 3).join(', ') || t(lang, 'nothing')}`;
    row.append(b, s1, s2);
    hitBox.append(row);
  }
  host.append(hitBox);

  const noiseNames: string[] = [];
  for (const h of dis.hop2) {
    for (const dr of h.drugs) {
      if (!hits.has(dr.n) && !noiseNames.includes(dr.n)) noiseNames.push(dr.n);
      if (noiseNames.length >= 34) break;
    }
    if (noiseNames.length >= 34) break;
  }
  const noiseBox = document.createElement('div');
  noiseBox.className = 'list';
  const h4b = document.createElement('h4');
  h4b.textContent = t(lang, 'noiseTitle');
  const p = document.createElement('p');
  p.className = 'noise';
  p.textContent = noiseNames.join(' · ');
  noiseBox.append(h4b, p);
  host.append(noiseBox);
}

function renderBar() {
  const dis = d();
  const shown: [string, string, boolean, boolean][] = [
    [t(lang, 'statEdges'), fmt(dis.degree), false, false],
    [t(lang, 'statGenes'), fmt(dis.geneCount), false, false],
    [t(lang, 'statProteins'), step >= 3 ? fmt(dis.partnerCount) : '—', false, false],
    [t(lang, 'statDrugs'), step >= 4 ? fmt(dis.hop2DrugCount) : '—', false, step >= 2 && dis.directDrugCount === 0 && step < 4],
    [t(lang, 'statHits'), step >= 5 ? fmt(dis.oncologyHits.length) : '—', step >= 5, false],
  ];
  const host = $('#stats');
  host.innerHTML = '';
  for (const [name, value, hit, zero] of shown) {
    const el = document.createElement('div');
    el.className = 'stat' + (hit ? ' is-hit' : '') + (zero ? ' is-zero' : '');
    el.innerHTML = `<span class="eyebrow"></span><span class="big"></span>`;
    el.querySelector('.eyebrow')!.textContent = name;
    el.querySelector('.big')!.textContent = value;
    host.append(el);
  }
  go.textContent = step >= STEPS - 1 ? t(lang, 'restart') : t(lang, 'next');
}

function renderCap() {
  const dis = d();
  const el = $('#cap');
  const drawnP = nodes.filter((n) => n.kind === 'protein').length;
  const drawnD = nodes.filter((n) => n.kind === 'drug' || n.kind === 'hit').length;
  const drawn = step >= 4 ? drawnP + drawnD : drawnP;
  const total = step >= 4 ? dis.partnerCount + dis.hop2DrugCount : dis.partnerCount;
  el.textContent = step >= 3 && drawn < total ? t(lang, 'showing', { n: fmt(drawn), m: fmt(total) }) : '';
}

function renderStatic() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const k = el.dataset.i18n as Key;
    el.textContent = t(lang, k);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-lang]')) {
    el.hidden = el.dataset.lang !== lang;
  }
  select.innerHTML = '';
  for (const k of Object.keys(DATA.diseases)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = label(k);
    o.selected = k === key;
    select.append(o);
  }
  document.documentElement.lang = lang;
}

function render() {
  build();
  renderSteps();
  renderLists();
  renderBar();
  renderCap();
}

/* ---------- events ---------- */

go.addEventListener('click', () => {
  step = step >= STEPS - 1 ? 0 : step + 1;
  render();
});

select.addEventListener('change', () => {
  key = select.value;
  step = 1;
  render();
  sayCap(d());
});

/* ---------- the live graph ----------
 *
 * The five diseases above ship with the page, so it works with the network off
 * and draws something on the first frame. Everything else is fetched: all
 * 17,080 diseases PrimeKG holds, from a Worker reading the whole graph —
 * 129,375 nodes and 8,100,498 edges — out of D1. Same walk, same shape of
 * answer; the only difference is that the walk happens when you ask for it.
 */
const API = 'https://primekg.caracara-plancus.workers.dev';

const find = $<HTMLInputElement>('#find');
const finds = $<HTMLDataListElement>('#finds');
const state = $<HTMLParagraphElement>('#state');
const hits = new Map<string, number>();

const say = (k: Key | '', vars?: Record<string, string>) => {
  state.textContent = k ? t(lang, k, vars) : '';
  state.hidden = !k;
};

const sayCap = (dis: Disease) =>
  dis.geneShown && dis.geneShown < dis.geneCount
    ? say('capped', { shown: fmt(dis.geneShown), total: fmt(dis.geneCount) })
    : say('');

let typing: number | undefined;
find.addEventListener('input', () => {
  const q = find.value.trim();
  window.clearTimeout(typing);
  if (q.length < 2) return say('');
  typing = window.setTimeout(async () => {
    try {
      const r = await fetch(`${API}/search?kind=disease&limit=12&q=${encodeURIComponent(q)}`);
      const { results } = (await r.json()) as { results: { id: number; name: string }[] };
      finds.innerHTML = '';
      hits.clear();
      for (const h of results) {
        hits.set(h.name, h.id);
        const o = document.createElement('option');
        o.value = h.name;
        finds.append(o);
      }
      say(results.length ? 'found' : 'nothing2', { n: String(results.length) });
    } catch {
      say('offline');
    }
  }, 220);
});

async function open(id: number) {
  const k = `live:${id}`;
  if (DATA.diseases[k]) {
    key = k; step = 1; renderStatic(); render(); sayCap(DATA.diseases[k]);
    return;
  }
  say('loading');
  try {
    const r = await fetch(`${API}/disease/${id}`);
    const dis = (await r.json()) as Disease & { id: number; error?: string };
    // A daily allowance reached is not a breakdown, and saying so keeps the
    // page from looking broken when it is merely rationed.
    if (dis.error) {
      say(/daily row read limit|exceeded/i.test(dis.error) ? 'overLimit' : 'offline');
      return;
    }
    if (!r.ok) throw new Error(String(r.status));
    // parentDrugs is only in the shipped data; nothing reads it.
    DATA.diseases[k] = { ...dis, parentDrugs: {} };
    key = k;
    step = 1;
    renderStatic();
    render();
    sayCap(dis);
  } catch {
    say('offline');
  }
}

const pick = () => {
  const id = hits.get(find.value.trim());
  if (id) { find.value = ''; void open(id); }
};
find.addEventListener('change', pick);
find.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(); });

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  let best: Node | null = null, bd = 14 * 14;
  for (const n of nodes) {
    const dx = n.x - x, dy = n.y - y;
    const q = dx * dx + dy * dy;
    if (q < bd) { bd = q; best = n; }
  }
  hover = best;
  if (best) {
    tip.textContent = best.sub ? `${best.label} · ${best.sub}` : best.label;
    tip.classList.add('on');
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.transform = `translate(${Math.min(Math.max(x - tw / 2, 6), r.width - tw - 6)}px, ${Math.max(y - th - 12, 6)}px)`;
  } else {
    tip.classList.remove('on');
  }
});
canvas.addEventListener('pointerleave', () => { hover = null; tip.classList.remove('on'); });

$('#language').addEventListener('click', () => {
  lang = lang === 'en' ? 'es' : 'en';
  try { localStorage.setItem('barp-lang', lang); } catch { /* private mode */ }
  renderStatic();
  render();
});

const about = $<HTMLDialogElement>('#about');
$('#about-open').addEventListener('click', () => about.showModal());
$('#about-close').addEventListener('click', () => about.close());

window.addEventListener('resize', () => { resize(); });

/* ---------- start ---------- */

try {
  const saved = localStorage.getItem('barp-lang');
  if (saved === 'es' || saved === 'en') lang = saved;
} catch { /* private mode */ }
if (!/^(en|es)$/.test(lang)) lang = 'en';
if (navigator.language?.startsWith('es') && !localStorage.getItem('barp-lang')) lang = 'es';

resize();
renderStatic();
step = 1;
render();
loop();
