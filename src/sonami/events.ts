// Historical tsunamigenic earthquakes as simplified sources: one or two planes with uniform slip whose moment
// matches the magnitude. Epicentres and magnitudes are USGS catalogue values; strike and dip follow published
// focal mechanisms; rupture placement and size are approximations of the published rupture areas.
import { thrustFromMagnitude, withMagnitude, type FaultSegment } from './okada.ts';

export interface QuakeEvent {
  id: string;
  name: { en: string; es: string };
  place: { en: string; es: string };
  date: string; // ISO, UTC
  magnitude: number;
  epicentre: [number, number]; // lon, lat
  segments: FaultSegment[];
  note?: { en: string; es: string };
}

const plane = (lat: number, lon: number, strike: number, dip: number, lengthKm: number, widthKm: number, topKm = 5) =>
  ({ lat, lon, strike, dip, rake: 90, lengthKm, widthKm, topKm });

export const EVENTS: QuakeEvent[] = [
  {
    id: 'valdivia-1960', name: { en: 'Valdivia 1960', es: 'Valdivia 1960' }, place: { en: 'Southern Chile', es: 'Sur de Chile' },
    date: '1960-05-22T19:11:20Z', magnitude: 9.5, epicentre: [-73.407, -38.143],
    segments: withMagnitude([plane(-41.8, -74.4, 7, 20, 900, 200)], 9.5),
  },
  {
    id: 'tohoku-2011', name: { en: 'Tōhoku 2011', es: 'Tōhoku 2011' }, place: { en: 'Japan', es: 'Japón' },
    date: '2011-03-11T05:46:24Z', magnitude: 9.1, epicentre: [142.373, 38.297],
    segments: withMagnitude([plane(38.1, 142.85, 195, 12, 450, 180, 3)], 9.1),
  },
  {
    id: 'sumatra-2004', name: { en: 'Sumatra–Andaman 2004', es: 'Sumatra–Andamán 2004' }, place: { en: 'Indian Ocean', es: 'Océano Índico' },
    date: '2004-12-26T00:58:53Z', magnitude: 9.1, epicentre: [95.982, 3.295],
    segments: withMagnitude([plane(5.6, 94.4, 330, 10, 600, 160), plane(10.8, 92.6, 350, 10, 600, 140)], 9.1),
  },
  {
    id: 'alaska-1964', name: { en: 'Alaska 1964', es: 'Alaska 1964' }, place: { en: 'Gulf of Alaska', es: 'Golfo de Alaska' },
    date: '1964-03-28T03:36:16Z', magnitude: 9.2, epicentre: [-147.65, 61.02],
    segments: withMagnitude([plane(59.3, -149.3, 236, 10, 700, 250)], 9.2),
  },
  {
    id: 'maule-2010', name: { en: 'Maule 2010', es: 'Maule 2010' }, place: { en: 'Central Chile', es: 'Chile central' },
    date: '2010-02-27T06:34:11Z', magnitude: 8.8, epicentre: [-72.898, -36.122],
    segments: [thrustFromMagnitude(8.8, -35.9, -73.1, 18, 18)],
  },
  {
    id: 'illapel-2015', name: { en: 'Illapel 2015', es: 'Illapel 2015' }, place: { en: 'Coquimbo, Chile', es: 'Coquimbo, Chile' },
    date: '2015-09-16T22:54:32Z', magnitude: 8.3, epicentre: [-71.674, -31.573],
    segments: [thrustFromMagnitude(8.3, -31.4, -71.9, 4, 19)],
  },
  {
    id: 'iquique-2014', name: { en: 'Iquique 2014', es: 'Iquique 2014' }, place: { en: 'Northern Chile', es: 'Norte de Chile' },
    date: '2014-04-01T23:46:47Z', magnitude: 8.2, epicentre: [-70.769, -19.61],
    segments: [thrustFromMagnitude(8.2, -19.7, -70.9, 357, 18)],
  },
  {
    id: 'arequipa-2001', name: { en: 'Arequipa 2001', es: 'Arequipa 2001' }, place: { en: 'Southern Peru', es: 'Sur del Perú' },
    date: '2001-06-23T20:33:14Z', magnitude: 8.4, epicentre: [-73.641, -16.264],
    segments: [thrustFromMagnitude(8.4, -16.9, -73.2, 310, 18)],
  },
  {
    id: 'cascadia-1700', name: { en: 'Cascadia 1700', es: 'Cascadia 1700' }, place: { en: 'Pacific Northwest', es: 'Noroeste del Pacífico' },
    date: '1700-01-26T05:00:00Z', magnitude: 9.0, epicentre: [-125.0, 45.0],
    segments: withMagnitude([plane(45.0, -125.0, 355, 12, 1000, 100)], 9.0),
    note: { en: 'Magnitude and rupture inferred from Japanese tsunami records and coastal geology.', es: 'Magnitud y ruptura inferidas de registros japoneses del tsunami y de la geología costera.' },
  },
];

/** A user's earthquake: a thrust centred on the clicked point, oriented by the seafloor slope unless given. */
export function customEvent(lat: number, lon: number, magnitude: number, strike: number): QuakeEvent {
  return {
    id: 'custom', name: { en: 'Your earthquake', es: 'Tu terremoto' }, place: { en: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, es: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°` },
    date: '', magnitude, epicentre: [lon, lat],
    segments: [thrustFromMagnitude(magnitude, lat, lon, strike, 15)],
  };
}
