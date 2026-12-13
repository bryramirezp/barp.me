// "How it works": the numbers behind the checks, from the scripts' output.
import propagator from './validation-propagator.json';
import conjunctions from './validation-conjunctions.json';
import stats from './catalog-stats.json';
import { number, type Lang } from './i18n.ts';

const REGIMES: Record<string, { en: string; es: string }> = {
  LEO: { en: 'Low orbit (below 2 000 km)', es: 'Órbita baja (bajo 2 000 km)' },
  MEO: { en: 'Medium orbit (GPS, Galileo…)', es: 'Órbita media (GPS, Galileo…)' },
  GEO: { en: 'Geostationary', es: 'Geoestacionaria' },
  HEO: { en: 'Highly elliptical', es: 'Muy elíptica' },
};
const HEAD = {
  en: ['Orbit', 'Objects', 'At the start', 'After 1 day', 'After 7 days'],
  es: ['Órbita', 'Objetos', 'Al inicio', 'Tras 1 día', 'Tras 7 días'],
};

function propagatorTable(lang: Lang): HTMLTableElement {
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const label of HEAD[lang]) { const th = document.createElement('th'); th.textContent = label; head.append(th); }
  const body = table.createTBody();
  for (const key of ['LEO', 'MEO', 'GEO', 'HEO']) {
    const row = (propagator.regimes as Record<string, { objects: number; offsets: { hours: number; medianKm: number; p90Km: number }[] }>)[key];
    if (!row) continue;
    const tr = body.insertRow();
    const cell = (text: string, num = false) => { const td = tr.insertCell(); td.textContent = text; if (num) td.className = 'num'; };
    cell(REGIMES[key][lang]);
    cell(number(row.objects, lang), true);
    for (const hours of [0, 24, 168]) {
      const o = row.offsets.find(x => x.hours === hours)!;
      cell(`${number(o.medianKm, lang, 1)} km (${number(o.p90Km, lang, 1)})`, true);
    }
  }
  return table;
}

export function renderAbout() {
  const near = conjunctions.thresholds[0], far = conjunctions.thresholds[1];
  const values: Record<string, (lang: Lang) => string> = {
    sampled: lang => number(propagator.sampled, lang),
    drawn: lang => number(stats.drawn, lang),
    satcat: lang => number(stats.satcatOnOrbit.total, lang),
    counted1: lang => number(near.countedPerDay, lang),
    model1: lang => number(near.modelPerDay, lang),
    counted5: lang => number(far.countedPerDay, lang),
    model5: lang => number(far.modelPerDay, lang),
    ratio1: lang => number(Math.round(near.modelPerDay / near.countedPerDay), lang),
    ratio5: lang => number(Math.round(far.modelPerDay / far.countedPerDay), lang),
    speed: lang => number(near.medianSpeedKms, lang, 1),
    hours: lang => number(conjunctions.hours, lang),
    lowObjects: lang => number(conjunctions.objects, lang),
    shell450: lang => number(Math.round(((far.byShell50km as Record<string, number>)['450'] / far.countedPerDay) * 100), lang),
    fetched: lang => new Date(stats.fetched).toLocaleString(lang === 'es' ? 'es-CL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC',
  };
  for (const lang of ['en', 'es'] as const) {
    document.querySelector(`#propagator-${lang}`)?.replaceChildren(propagatorTable(lang));
    for (const node of document.querySelectorAll<HTMLElement>(`[data-lang="${lang}"] [data-value]`)) node.textContent = values[node.dataset.value!]?.(lang) ?? '';
  }
}
