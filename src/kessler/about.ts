// "How it works": the numbers behind the checks, from the scripts' output.
import propagator from './validation-propagator.json';
import conjunctions from './validation-conjunctions.json';
import stats from './catalog-stats.json';
import future from './validation-future.json';
import { ACTIVE, DERELICT, DEBRIS } from './future.ts';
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

const CLOUD_HEAD = {
  en: ['Cloud', 'Broke up', 'Catalogued', 'Still up, 2026', 'Model', 'Typical miss'],
  es: ['Nube', 'Se rompió', 'Catalogados', 'Aún arriba, 2026', 'Modelo', 'Error típico'],
};
const SPECIES = {
  en: [['Kind', 'Mass', 'Area', 'From'], ['Working satellite', ACTIVE, 'mass by kind, weighted; SATCAT radar size'], ['Dead satellite or rocket body', DERELICT, 'mass by kind, weighted; SATCAT radar size'], ['Debris over 10 cm', DEBRIS, 'MOCAT']],
  es: [['Tipo', 'Masa', 'Área', 'De dónde'], ['Satélite activo', ACTIVE, 'masa por tipo, ponderada; tamaño de radar del SATCAT'], ['Satélite muerto o etapa', DERELICT, 'masa por tipo, ponderada; tamaño de radar del SATCAT'], ['Escombro de más de 10 cm', DEBRIS, 'MOCAT']],
} as const;

function table(head: readonly string[], rows: { text: string; num?: boolean }[][]): HTMLTableElement {
  const t = document.createElement('table');
  const tr = t.createTHead().insertRow();
  for (const label of head) { const th = document.createElement('th'); th.textContent = label; tr.append(th); }
  const body = t.createTBody();
  for (const row of rows) { const r = body.insertRow(); for (const c of row) { const td = r.insertCell(); td.textContent = c.text; if (c.num) td.className = 'num'; } }
  return t;
}

function cloudTable(lang: Lang) {
  const pct = (v: number) => `${number(v * 100, lang)} %`;
  return table(CLOUD_HEAD[lang], future.clouds.map(c => {
    const last = c.years.at(-1)!;
    return [{ text: c.name }, { text: c.date.slice(0, 4), num: true }, { text: number(c.catalogued, lang), num: true }, { text: pct(last.observed), num: true }, { text: pct(last.model), num: true }, { text: `${number(c.rms * 100, lang)} pts`, num: true }];
  }));
}

function speciesTable(lang: Lang) {
  const [head, ...rows] = SPECIES[lang];
  return table(head as readonly string[], rows.map(([name, k, from]) => {
    const kind = k as { massKg: number; radiusM: number };
    return [{ text: name as string }, { text: `${number(kind.massKg, lang, 2)} kg`, num: true }, { text: `${number(Math.PI * kind.radiusM ** 2, lang, kind.radiusM < 0.2 ? 3 : 2)} m²`, num: true }, { text: from as string }];
  }));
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
    solar: lang => number(future.fittedSolar, lang, 1),
    futureRms: lang => number(future.rms * 100, lang),
    futureRms0: lang => number(future.scan[0][1] * 100, lang),
    collisionsToday: lang => number(future.collisionsPerYearToday, lang, 2),
    collisionsEvery: lang => number(Math.round(1 / future.collisionsPerYearToday), lang),
    sbmIridium: lang => number(future.breakups[2].model, lang),
    catIridium: lang => number(future.breakups[2].catalogued, lang),
    sbmFengyun: lang => number(future.breakups[0].model, lang),
    catFengyun: lang => number(future.breakups[0].catalogued, lang),
    sbmCosmos: lang => number(future.breakups[1].model, lang),
    catCosmos: lang => number(future.breakups[1].catalogued, lang),
    fetched: lang => new Date(stats.fetched).toLocaleString(lang === 'es' ? 'es-CL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC',
  };
  for (const lang of ['en', 'es'] as const) {
    document.querySelector(`#propagator-${lang}`)?.replaceChildren(propagatorTable(lang));
    document.querySelector(`#species-${lang}`)?.replaceChildren(speciesTable(lang));
    document.querySelector(`#clouds-${lang}`)?.replaceChildren(cloudTable(lang));
    for (const node of document.querySelectorAll<HTMLElement>(`[data-lang="${lang}"] [data-value]`)) node.textContent = values[node.dataset.value!]?.(lang) ?? '';
  }
}
