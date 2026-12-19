// Energy sources for Empuje. One idea puts them all on the same footing: a rocket turns power into a jet, and the jet's
// power is P = ½·T·vₑ. What a source costs is how many kilograms of engine (and reactor or power plant) it needs per
// watt of jet: its specific power, W/kg. Chemical engines draw their power from the propellant itself and are very
// light for it; a reactor or a power plant is heavy. So, for the same engine mass, more exhaust speed means less thrust:
// T = 2·(specific power)·(engine mass) / vₑ.
//
// vₑ: effective exhaust speed in vacuum (Isp·g₀). seaLevel: thrust at sea level as a share of vacuum thrust (a nozzle
// made for vacuum loses thrust to the air's pressure). tanks: tank and structure mass per kg of propellant.

export interface Source {
  key: string;
  name: { en: string; es: string };
  ve: number; // m/s
  specificPower: number; // W of jet per kg of engine
  seaLevel: number; // 0..1
  tanks: number; // kg per kg of propellant
  energy: string; // what stores the energy, for the panel
  note: { en: string; es: string };
  hypothetical?: boolean;
}

export const SOURCES: Source[] = [
  {
    key: 'solid',
    name: { en: 'Solid propellant', es: 'Propelente sólido' },
    ve: 2_640, // SLS booster, 269 s vacuum
    specificPower: 20e6, // the case is the tank; the nozzle is a small share of the mass
    seaLevel: 0.92, // 3.3 / 3.6 Mlbf
    tanks: 0.158, // SLS booster: 99.3 t empty for 626.7 t of propellant
    energy: 'PBAN + ammonium perchlorate + aluminium',
    note: { en: 'SLS five-segment booster (NASA). Simple and powerful, heavy case.', es: 'Propulsor de cinco segmentos del SLS (NASA). Simple y potente, carcasa pesada.' },
  },
  {
    key: 'kerosene',
    name: { en: 'Kerosene + oxygen', es: 'Queroseno + oxígeno' },
    ve: 3_050, // Merlin 1D, 311 s vacuum
    specificPower: 2.97e6, // ½ · 914 kN · 3.05 km/s / 470 kg
    seaLevel: 0.92, // 845 / 914 kN
    tanks: 0.045, // Falcon 9 first stage, dense propellants (estimate)
    energy: 'RP-1 + LOX',
    note: { en: 'SpaceX Merlin 1D (figures from Wikipedia). Dense fuel, small tanks.', es: 'Merlin 1D de SpaceX (cifras de Wikipedia). Combustible denso, tanques pequeños.' },
  },
  {
    key: 'methane',
    name: { en: 'Methane + oxygen', es: 'Metano + oxígeno' },
    ve: 3_400, // Raptor 2, ~347 s vacuum-equivalent at its sea-level nozzle
    specificPower: 2.5e6, // ½ · 2.40 MN · 3.40 km/s / 1,630 kg
    seaLevel: 0.94,
    tanks: 0.05,
    energy: 'CH₄ + LOX',
    note: { en: 'SpaceX Raptor 2 (figures from Wikipedia).', es: 'Raptor 2 de SpaceX (cifras de Wikipedia).' },
  },
  {
    key: 'hydrogen',
    name: { en: 'Hydrogen + oxygen', es: 'Hidrógeno + oxígeno' },
    ve: 4_436, // RS-25, 452.3 s
    specificPower: 1.44e6, // ½ · 2,279 kN · 4.436 km/s / 3.5 t
    seaLevel: 0.81, // 1,852 / 2,279 kN
    tanks: 0.088, // SLS core: 86.5 t of tanks and structure for 987.5 t
    energy: 'LH₂ + LOX',
    note: { en: 'RS-25 on the SLS core stage (NASA). Best chemical exhaust, bulky tanks.', es: 'RS-25 de la etapa central del SLS (NASA). El mejor escape químico, tanques voluminosos.' },
  },
  {
    key: 'ntr',
    name: { en: 'Nuclear thermal', es: 'Nuclear térmico' },
    ve: 8_580, // SNRE, 875 s
    specificPower: 125e3, // ½ · 73 kN · 8.58 km/s / 2.5 t (engine mass assumed)
    seaLevel: 0.7, // ASSUMPTION: a high-expansion nozzle near the ground
    tanks: 0.2, // liquid hydrogen alone: low density, big insulated tanks (ASSUMPTION)
    energy: 'uranium fission heating hydrogen',
    note: { en: 'NASA\'s Small Nuclear Rocket Engine (Borowski & Sefcik 2015). Twice the exhaust speed, a heavy reactor.', es: 'El Small Nuclear Rocket Engine de la NASA (Borowski y Sefcik 2015). El doble de velocidad de escape, un reactor pesado.' },
  },
  {
    key: 'ion',
    name: { en: 'Nuclear electric (ion)', es: 'Nuclear eléctrico (iones)' },
    ve: 40_000, // NEXT-class gridded ion thruster, ~4,100 s
    specificPower: 25, // W of jet per kg of thruster + reactor + radiators (ASSUMPTION, typical study value)
    seaLevel: 0, // ion thrusters do not run in air
    tanks: 0.1,
    energy: 'fission reactor → electricity → xenon ions',
    note: { en: 'NASA NEXT-class thruster on a reactor. Ten times the exhaust speed of hydrogen, a whisper of thrust.', es: 'Propulsor tipo NEXT de la NASA sobre un reactor. Diez veces la velocidad de escape del hidrógeno, un susurro de empuje.' },
  },
  {
    key: 'fusion',
    name: { en: 'Fusion (concept)', es: 'Fusión (concepto)' },
    ve: 100_000,
    specificPower: 1_000,
    seaLevel: 0,
    tanks: 0.1,
    energy: 'deuterium–helium-3 fusion (not yet built)',
    note: { en: 'Hypothetical: no fusion rocket exists. Numbers in the range of published concept studies.', es: 'Hipotético: no existe un cohete de fusión. Números del orden de estudios de concepto publicados.' },
    hypothetical: true,
  },
];

export const SOURCE_BY_KEY = new Map(SOURCES.map((s) => [s.key, s]));
