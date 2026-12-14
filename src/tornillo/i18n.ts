export type Lang = 'en' | 'es';

const en = {
  kicker: 'Space Launch System · Block 1',
  title: 'Every part of a rocket',
  lede: 'NASA’s Moon rocket, split into 136 parts: everything you can see from outside, the pieces hidden inside, and the workings of its four engines. 98 metres, 2.6 million kilograms at liftoff.',
  instruction: 'Click any part.',
  hint: 'Drag to turn, scroll to zoom.',
  parts: '{n} parts',
  partOf: 'Part {i} of {n}',
  copyOf: 'one of {n}',
  inModel: 'In the model',
  tall: '{h} tall',
  wide: '{w} wide',
  sourceNasa: 'NASA geometry',
  sourceRebuilt: 'Rebuilt here',
  sourceMixed: 'NASA + rebuilt',
  sourceNasaTip: 'Shape taken from NASA’s 3D model.',
  sourceRebuiltTip: 'Missing from NASA’s model: rebuilt from published dimensions.',
  sourceMixedTip: 'NASA’s detail parts plus a shell rebuilt from published dimensions.',
  isolate: 'Show alone',
  showAll: 'Show all',
  hide: 'Hide',
  hideTip: 'Hide this part to see what is behind or inside it (H)',
  unhide: 'Show hidden ({n})',
  hiddenMark: 'hidden',
  cut: 'Cut',
  cutTip: 'Cut the rocket open where you are looking (C)',
  depth: 'Depth',
  focus: 'Zoom to it',
  close: 'Close',
  search: 'Find a part',
  explode: 'Pull apart',
  loading: 'Loading the rocket… {p}',
  loadFailed: 'The model could not be loaded.',
  noGl: 'This browser cannot draw the model: it needs WebGL.',
  about: 'How it’s made',
  back: 'barp.me',
  language: 'Español',
  next: 'Next part',
  previous: 'Previous part',
};

const es: typeof en = {
  kicker: 'Space Launch System · Bloque 1',
  title: 'Cada pieza de un cohete',
  lede: 'El cohete lunar de la NASA, separado en 136 piezas: todo lo que se ve desde afuera, las piezas escondidas adentro y el interior de sus cuatro motores. 98 metros, 2,6 millones de kilos al despegar.',
  instruction: 'Haz clic en cualquier pieza.',
  hint: 'Arrastra para girar, rueda para acercar.',
  parts: '{n} piezas',
  partOf: 'Pieza {i} de {n}',
  copyOf: 'una de {n}',
  inModel: 'En el modelo',
  tall: '{h} de alto',
  wide: '{w} de ancho',
  sourceNasa: 'Geometría de la NASA',
  sourceRebuilt: 'Reconstruida aquí',
  sourceMixed: 'NASA + reconstruida',
  sourceNasaTip: 'Forma tomada del modelo 3D de la NASA.',
  sourceRebuiltTip: 'Falta en el modelo de la NASA: reconstruida con medidas publicadas.',
  sourceMixedTip: 'Piezas de detalle de la NASA más un casco reconstruido con medidas publicadas.',
  isolate: 'Ver sola',
  showAll: 'Ver todo',
  hide: 'Ocultar',
  hideTip: 'Oculta esta pieza para ver lo que hay detrás o adentro (H)',
  unhide: 'Mostrar ocultas ({n})',
  hiddenMark: 'oculta',
  cut: 'Corte',
  cutTip: 'Abre el cohete en corte donde estás mirando (C)',
  depth: 'Profundidad',
  focus: 'Acercar',
  close: 'Cerrar',
  search: 'Buscar una pieza',
  explode: 'Separar',
  loading: 'Cargando el cohete… {p}',
  loadFailed: 'No se pudo cargar el modelo.',
  noGl: 'Este navegador no puede dibujar el modelo: necesita WebGL.',
  about: 'Cómo está hecho',
  back: 'barp.me',
  language: 'English',
  next: 'Pieza siguiente',
  previous: 'Pieza anterior',
};

export const STRINGS = { en, es };
export type StringKey = keyof typeof en;

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''));
}

/** "4.3 m" / "4,3 m". */
export function metres(value: number, lang: Lang): string {
  const digits = value < 10 ? 1 : 0;
  return `${value.toLocaleString(lang === 'es' ? 'es-CL' : 'en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })} m`;
}
