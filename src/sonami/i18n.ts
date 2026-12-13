export type Lang = 'en' | 'es';

const en = {
  kicker: 'Tsunami simulator',
  question: 'How many minutes do you have?',
  instruction: 'Press and hold the sea to set off an earthquake.',
  holdHint: 'The longer you hold, the stronger it is.',
  land: 'That’s land. Press and hold the sea.',
  history: 'Relive a historical tsunami',
  yours: 'Your earthquake',
  pause: 'Pause',
  resume: 'Resume',
  replay: 'Watch again',
  peakTitle: 'Highest wave in 24 hours',
  legendPeak: '10 cm … 5 m',
  atSource: 'at the rupture',
  about: 'How it works',
  close: 'Close',
  noToken: 'The map needs a Mapbox token, so the model is shown on a flat map.',
  noGpu: 'This browser cannot run the model: it needs WebGL 2 with 32-bit float rendering.',
  loadFailed: 'The ocean data could not be loaded.',
  back: 'barp.me',
  language: 'Español',
};

const es: typeof en = {
  kicker: 'Simulador de tsunamis',
  question: '¿Cuántos minutos tienes?',
  instruction: 'Mantén presionado el mar para provocar un terremoto.',
  holdHint: 'Cuanto más lo mantienes, más fuerte es.',
  land: 'Eso es tierra. Mantén presionado el mar.',
  history: 'Revivir un tsunami histórico',
  yours: 'Tu terremoto',
  pause: 'Pausa',
  resume: 'Seguir',
  replay: 'Ver de nuevo',
  peakTitle: 'Ola más alta en 24 horas',
  legendPeak: '10 cm … 5 m',
  atSource: 'en la ruptura',
  about: 'Cómo funciona',
  close: 'Cerrar',
  noToken: 'El mapa necesita un token de Mapbox, así que el modelo se muestra en un mapa plano.',
  noGpu: 'Este navegador no puede correr el modelo: necesita WebGL 2 con renderizado en coma flotante de 32 bits.',
  loadFailed: 'No se pudieron cargar los datos del océano.',
  back: 'barp.me',
  language: 'English',
};

export const STRINGS = { en, es };
export type StringKey = keyof typeof en;

/** "7 h 06 min" from seconds. */
export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}
