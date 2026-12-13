// The 52 plates of PB2002 (Bird 2003) by code, for naming the fault being broken.
const NAMES: Record<string, [string, string]> = {
  AF: ['Africa', 'África'], AM: ['Amur', 'Amur'], AN: ['Antarctica', 'Antártica'], AP: ['Altiplano', 'Altiplano'],
  AR: ['Arabia', 'Arabia'], AS: ['Aegean Sea', 'Egea'], AT: ['Anatolia', 'Anatolia'], AU: ['Australia', 'Australia'],
  BH: ['Birds Head', 'Cabeza de Pájaro'], BR: ['Balmoral Reef', 'Arrecife Balmoral'], BS: ['Banda Sea', 'Mar de Banda'],
  BU: ['Burma', 'Birmania'], CA: ['Caribbean', 'Caribe'], CL: ['Caroline', 'Carolinas'], CO: ['Cocos', 'Cocos'],
  CR: ['Conway Reef', 'Arrecife Conway'], EA: ['Easter', 'Pascua'], EU: ['Eurasia', 'Eurasia'], FT: ['Futuna', 'Futuna'],
  GP: ['Galápagos', 'Galápagos'], IN: ['India', 'India'], JF: ['Juan de Fuca', 'Juan de Fuca'],
  JZ: ['Juan Fernández', 'Juan Fernández'], KE: ['Kermadec', 'Kermadec'], MA: ['Mariana', 'Marianas'], MN: ['Manus', 'Manus'],
  MO: ['Maoke', 'Maoke'], MS: ['Molucca Sea', 'Mar de las Molucas'], NA: ['North America', 'Norteamérica'],
  NB: ['North Bismarck', 'Bismarck Norte'], ND: ['North Andes', 'Andes del Norte'], NH: ['New Hebrides', 'Nuevas Hébridas'],
  NI: ['Niuafo’ou', 'Niuafo’ou'], NZ: ['Nazca', 'Nazca'], OK: ['Okhotsk', 'Ojotsk'], ON: ['Okinawa', 'Okinawa'],
  PA: ['Pacific', 'Pacífico'], PM: ['Panama', 'Panamá'], PS: ['Philippine Sea', 'Mar de Filipinas'], RI: ['Rivera', 'Rivera'],
  SA: ['South America', 'Sudamérica'], SB: ['South Bismarck', 'Bismarck Sur'], SC: ['Scotia', 'Scotia'],
  SL: ['Shetland', 'Shetland'], SO: ['Somalia', 'Somalía'], SS: ['Solomon Sea', 'Mar de Salomón'], SU: ['Sunda', 'Sonda'],
  SW: ['Sandwich', 'Sandwich'], TI: ['Timor', 'Timor'], TO: ['Tonga', 'Tonga'], WL: ['Woodlark', 'Woodlark'],
  YA: ['Yangtze', 'Yangtsé'],
};

/** "Nazca → South America" for a trench (the sinking plate first), "Pacific – Australia" otherwise. */
export function plateLabel(pair: string, lang: 'en' | 'es'): string {
  const name = (code: string) => NAMES[code]?.[lang === 'en' ? 0 : 1] ?? code;
  const [a, b] = pair.split(/[-\\/]/);
  if (pair.includes('\\')) return `${name(a)} → ${name(b)}`;
  if (pair.includes('/')) return `${name(b)} → ${name(a)}`;
  return `${name(a)} – ${name(b)}`;
}
