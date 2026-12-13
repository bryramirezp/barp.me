// "Does it match reality?": the model's first-arrival times against every instrumental travel time NOAA NCEI lists
// for the historical events (built by scripts/sonami/validate-ncei.ts into validation-ncei.json).
import data from './validation-ncei.json';
import { duration } from './i18n.ts';

type Lang = 'en' | 'es';
interface Point { ncei: number; place: string; kind: 'tide-gauge' | 'deep-ocean'; observed: number; model: number | null; offsetKm: number }
interface Summary { compared: number; medianErrorMin: number; medianAbsErrorMin: number; within10pct: number }
interface EventResult { nceiEventId: number; name: { en: string; es: string }; summary: Summary & { gauges: number; notReached: number }; points: Point[] }
const results = data as unknown as {
  source: string; fetched: string;
  overall: { all: Summary & { medianAbsErrorPct: number }; tideGauges: Summary & { medianAbsErrorPct: number }; deepOcean: Summary & { medianAbsErrorPct: number } };
  events: Record<string, EventResult>;
};

const ORDER = ['valdivia-1960', 'alaska-1964', 'arequipa-2001', 'sumatra-2004', 'maule-2010', 'tohoku-2011', 'iquique-2014', 'illapel-2015'];
const KINDS = { 'tide-gauge': { color: '#338ced', en: 'Coastal tide gauge', es: 'Mareógrafo costero' }, 'deep-ocean': { color: '#e76624', en: 'Deep-ocean buoy (DART)', es: 'Boya de mar abierto (DART)' } };
const pct = (v: number, lang: Lang) => `${Math.round(v * 100)} %`.replace('.', lang === 'es' ? ',' : '.');
const minutes = (v: number, lang: Lang) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))} min`.replace('.', lang === 'es' ? ',' : '.');

const TEXT = {
  en: {
    intro: (n: number, events: number) => `Every instrumental arrival that NOAA’s Global Historical Tsunami Database lists for ${events} of these earthquakes, ${n} in all from coastal tide gauges and deep-ocean buoys, against the model’s arrival at the nearest ocean cell:`,
    headline: (o: typeof results.overall) => `Half the arrivals are within ${pct(o.all.medianAbsErrorPct / 100, 'en')} of the observed travel time, and ${pct(o.all.within10pct, 'en')} within 10 %. The model tends to arrive early, by a median of ${Math.round(-o.all.medianErrorMin)} minutes. At the open-ocean buoys, with no harbour in between, the median difference is ${Math.round(o.deepOcean.medianAbsErrorMin)} minutes.`,
    axisX: 'Observed travel time (h)', axisY: 'Model (h)', diagonal: 'model = observed', band: '±10 %',
    head: ['Earthquake', 'Compared', 'Model − observed (median)', 'Within 10 %'],
    tooltip: (p: Point, event: string) => [`${p.place} · ${event}`, `Observed ${duration(p.observed * 60)} · model ${duration((p.model ?? 0) * 60)}`],
    note: 'The early bias has known causes. The model counts the wave as arrived when the sea moves 1 cm, while a first arrival read off a tide gauge, among tides and harbour noise, is usually noticed later. It reads the wave at its 28 km ocean cell, up to tens of kilometres offshore of a gauge that may sit at the head of a long, shallow bay. And over thousands of kilometres real tsunamis travel 1–2 % slower than the shallow-water equations predict, because seawater is compressible and the seafloor yields under the wave (Watada et al., 2014). The points at 0 h are gauges inside the rupture area, where the model’s sea moves at once; a few NCEI entries are also clearly off.',
    source: (r: typeof results) => `Observations: ${r.source}, fetched ${r.fetched}; instrumental records only, not flagged doubtful. A table of every point is in the source repository.`,
  },
  es: {
    intro: (n: number, events: number) => `Todas las llegadas instrumentales que la Global Historical Tsunami Database de NOAA registra para ${events} de estos terremotos, ${n} en total entre mareógrafos costeros y boyas de mar abierto, frente a la llegada del modelo a la celda de océano más cercana:`,
    headline: (o: typeof results.overall) => `La mitad de las llegadas difiere menos de ${pct(o.all.medianAbsErrorPct / 100, 'es')} del tiempo de viaje observado, y el ${pct(o.all.within10pct, 'es')} difiere menos de 10 %. El modelo tiende a llegar antes, por una mediana de ${Math.round(-o.all.medianErrorMin)} minutos. En las boyas de mar abierto, sin un puerto de por medio, la diferencia mediana es de ${Math.round(o.deepOcean.medianAbsErrorMin)} minutos.`,
    axisX: 'Tiempo de viaje observado (h)', axisY: 'Modelo (h)', diagonal: 'modelo = observado', band: '±10 %',
    head: ['Terremoto', 'Comparadas', 'Modelo − observado (mediana)', 'Dentro de 10 %'],
    tooltip: (p: Point, event: string) => [`${p.place} · ${event}`, `Observado ${duration(p.observed * 60)} · modelo ${duration((p.model ?? 0) * 60)}`],
    note: 'El adelanto tiene causas conocidas. El modelo da la ola por llegada cuando el mar se mueve 1 cm, mientras que una primera llegada leída en un mareógrafo, entre la marea y el ruido del puerto, suele notarse más tarde. Lee la ola en su celda oceánica de 28 km, hasta decenas de kilómetros mar adentro de un mareógrafo que puede estar al fondo de una bahía larga y poco profunda. Y a lo largo de miles de kilómetros los tsunamis reales viajan 1–2 % más lento de lo que predicen las ecuaciones de aguas someras, porque el agua de mar es compresible y el fondo cede bajo la ola (Watada et al., 2014). Los puntos en 0 h son mareógrafos dentro de la zona de ruptura, donde el mar del modelo se mueve de inmediato; algunas entradas de NCEI además están claramente mal.',
    source: (r: typeof results) => `Observaciones: ${r.source}, descargadas el ${r.fetched}; solo registros instrumentales no marcados como dudosos. La tabla con cada punto está en el repositorio del código.`,
  },
};

const SVG = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent?.append(node);
  return node;
}

/** Model against observed arrival, one dot per gauge, with the 1:1 line and a ±10 % band. */
function scatter(lang: Lang): HTMLElement {
  const text = TEXT[lang];
  const W = 640, H = 380, left = 46, right = 12, top = 12, bottom = 40, maxH = 26;
  const x = (h: number) => left + (h / maxH) * (W - left - right), y = (h: number) => H - bottom - (h / maxH) * (H - top - bottom);
  const figure = document.createElement('figure');
  figure.className = 'validation-plot';
  const legend = document.createElement('p');
  legend.className = 'plot-legend';
  const points = ORDER.flatMap(id => (results.events[id]?.points ?? []).filter(p => p.model != null).map(p => ({ ...p, event: results.events[id].name[lang] })));
  for (const kind of ['tide-gauge', 'deep-ocean'] as const) {
    const item = document.createElement('span');
    item.innerHTML = `<i style="background:${KINDS[kind].color}"></i>`;
    item.append(`${KINDS[kind][lang]} · ${points.filter(p => p.kind === kind).length}`);
    legend.append(item);
  }
  const diagonal = document.createElement('span');
  diagonal.innerHTML = '<b class="line-key" aria-hidden="true"></b>';
  diagonal.append(`${text.diagonal} · ${text.band}`);
  legend.append(diagonal);
  figure.append(legend);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${text.axisY} vs ${text.axisX}` });
  for (let h = 0; h <= 24; h += 4) {
    svg('line', { x1: x(h), x2: x(h), y1: y(0), y2: y(maxH), class: 'grid' }, root);
    svg('line', { y1: y(h), y2: y(h), x1: x(0), x2: x(maxH), class: 'grid' }, root);
    svg('text', { x: x(h), y: H - bottom + 16, 'text-anchor': 'middle', class: 'tick' }, root).textContent = String(h);
    svg('text', { x: left - 8, y: y(h) + 4, 'text-anchor': 'end', class: 'tick' }, root).textContent = String(h);
  }
  svg('polygon', { points: `${x(0)},${y(0)} ${x(maxH)},${y(maxH * 1.1)} ${x(maxH)},${y(maxH * 0.9)}`, class: 'band' }, root);
  svg('line', { x1: x(0), y1: y(0), x2: x(maxH), y2: y(maxH), class: 'diagonal' }, root);
  svg('text', { x: (left + W - right) / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, root).textContent = text.axisX;
  svg('text', { x: 12, y: (top + H - bottom) / 2, 'text-anchor': 'middle', class: 'axis', transform: `rotate(-90 12 ${(top + H - bottom) / 2})` }, root).textContent = text.axisY;
  // Buoys on top: there are few, and they are the cleanest comparison.
  for (const p of [...points.filter(p => p.kind === 'tide-gauge'), ...points.filter(p => p.kind === 'deep-ocean')]) {
    svg('circle', { cx: x(p.observed / 60), cy: y(Math.min(maxH, (p.model ?? 0) / 60)), r: 4, fill: KINDS[p.kind].color, class: 'dot' }, root);
  }
  figure.append(root);

  const tip = document.createElement('div');
  tip.className = 'plot-tip';
  tip.hidden = true;
  figure.append(tip);
  root.addEventListener('pointermove', e => {
    const box = root.getBoundingClientRect(), scale = W / box.width;
    const px = (e.clientX - box.left) * scale, py = (e.clientY - box.top) * scale;
    let best: (typeof points)[number] | null = null, bestD = 14;
    for (const p of points) {
      const d = Math.hypot(x(p.observed / 60) - px, y((p.model ?? 0) / 60) - py);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best) { tip.hidden = true; return; }
    const [title, line] = text.tooltip(best, best.event);
    tip.replaceChildren(Object.assign(document.createElement('strong'), { textContent: title }), document.createElement('br'), line);
    tip.hidden = false;
    const fx = x(best.observed / 60) / scale, fy = y((best.model ?? 0) / 60) / scale;
    tip.style.left = `${Math.min(box.width - 240, Math.max(0, fx + 10))}px`;
    tip.style.top = `${Math.max(0, legend.offsetHeight + fy - tip.offsetHeight - 12)}px`; // above the dot
  });
  root.addEventListener('pointerleave', () => { tip.hidden = true; });
  return figure;
}

function table(lang: Lang): HTMLTableElement {
  const text = TEXT[lang], node = document.createElement('table');
  const rows = ORDER.filter(id => results.events[id]).map(id => {
    const { name, summary } = results.events[id];
    return `<tr><td>${name[lang]}</td><td class="num">${summary.compared}</td><td class="num">${minutes(summary.medianErrorMin, lang)}</td><td class="num">${pct(summary.within10pct, lang)}</td></tr>`;
  }).join('');
  node.innerHTML = `<thead><tr>${text.head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
  return node;
}

export function renderValidation() {
  const events = ORDER.filter(id => results.events[id]).length;
  for (const lang of ['en', 'es'] as const) {
    const host = document.getElementById(`validation-${lang}`);
    if (!host) continue;
    const text = TEXT[lang];
    const paragraph = (content: string, className = '') => Object.assign(document.createElement('p'), { textContent: content, className });
    host.replaceChildren(
      paragraph(text.intro(results.overall.all.compared, events)),
      paragraph(text.headline(results.overall), 'validation-headline'),
      scatter(lang),
      table(lang),
      paragraph(text.note),
      paragraph(text.source(results), 'sources'),
    );
  }
}
