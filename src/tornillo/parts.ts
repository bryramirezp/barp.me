// The parts of NASA's Space Launch System Block 1, as split by scripts/tornillo/build_sls.py. Each mesh in
// public/tornillo/sls.glb is named `${id}#${instance}`. `source` says where the geometry comes from: NASA's model,
// rebuilt here from published dimensions, or both.
import type { Lang } from './i18n.ts';

type Text = Record<Lang, string>;
export type Group = 'las' | 'orion' | 'upper' | 'core' | 'engines' | 'boosters';
export type Finish = 'white' | 'foam' | 'metal' | 'dark' | 'nozzle' | 'copper' | 'gold' | 'panel' | 'ablator' | 'silver' | 'gray';
export type Source = 'nasa' | 'rebuilt' | 'mixed';

export interface Part {
  id: string;
  group: Group;
  finish: Finish;
  source: Source;
  name: Text;
  text: Text;
  facts?: [Text, Text][];
}

export const GROUPS: Record<Group, Text> = {
  las: { en: 'Launch abort system', es: 'Sistema de escape' },
  orion: { en: 'Orion spacecraft', es: 'Nave Orion' },
  upper: { en: 'Upper stage and adapters', es: 'Etapa superior y adaptadores' },
  core: { en: 'Core stage', es: 'Etapa central' },
  engines: { en: 'RS-25 engines', es: 'Motores RS-25' },
  boosters: { en: 'Solid rocket boosters', es: 'Propulsores sólidos' },
};

const f = (en: string, es: string): Text => ({ en, es });
const fact = (ken: string, kes: string, ven: string, ves: string = ven): [Text, Text] => [f(ken, kes), f(ven, ves)];

export const PARTS: Part[] = [
  // ---------- launch abort system ----------
  {
    id: 'las-nose', group: 'las', finish: 'white', source: 'rebuilt',
    name: f('Nose cone', 'Cono de punta'),
    text: f('The tip of the abort tower and the highest point of the rocket. It shapes the airflow over the tower at supersonic speed.',
      'La punta de la torre de escape y el punto más alto del cohete. Da forma al flujo de aire sobre la torre a velocidad supersónica.'),
  },
  {
    id: 'las-acm', group: 'las', finish: 'white', source: 'rebuilt',
    name: f('Attitude control motor', 'Motor de control de actitud'),
    text: f('A solid motor with eight valves around its waist. During an abort it steers the capsule and turns it heat shield first, ready for the parachutes.',
      'Un motor sólido con ocho válvulas alrededor de su cintura. En un escape dirige la cápsula y la gira con el escudo térmico hacia adelante, lista para los paracaídas.'),
    facts: [fact('Thrust', 'Empuje', 'up to 7,000 lbf (31 kN), in any direction', 'hasta 31 kN (7000 lbf), en cualquier dirección'), fact('Valves', 'Válvulas', '8'), fact('Built by', 'Fabricante', 'Northrop Grumman')],
  },
  {
    id: 'las-jettison-motor', group: 'las', finish: 'gray', source: 'rebuilt',
    name: f('Jettison motor', 'Motor de eyección'),
    text: f('Pulls the whole abort system away from Orion once it is no longer needed. It is the only abort-system motor that fires on every flight, Artemis I included.',
      'Separa todo el sistema de escape de Orion cuando ya no se necesita. Es el único motor del sistema que se enciende en todos los vuelos, también en Artemis I.'),
    facts: [fact('Built by', 'Fabricante', 'Aerojet Rocketdyne')],
  },
  {
    id: 'las-abort-nozzles', group: 'las', finish: 'dark', source: 'nasa',
    name: f('Abort motor nozzles', 'Toberas del motor de escape'),
    text: f('Four nozzles angled outward so the abort motor’s exhaust clears the capsule below. The motor is reverse-flow: its gas travels up the case and leaves through these.',
      'Cuatro toberas inclinadas hacia afuera para que el chorro del motor de escape no toque la cápsula de abajo. El motor es de flujo inverso: el gas sube por la carcasa y sale por aquí.'),
    facts: [fact('Nozzles', 'Toberas', '4')],
  },
  {
    id: 'las-abort-motor', group: 'las', finish: 'white', source: 'rebuilt',
    name: f('Abort motor', 'Motor de escape'),
    text: f('If the rocket fails on the pad or during the climb, this motor pulls the crew module clear of it in a few seconds.',
      'Si el cohete falla en la plataforma o durante el ascenso, este motor aleja el módulo de tripulación en pocos segundos.'),
    facts: [fact('Thrust', 'Empuje', 'about 400,000 lbf (1.8 MN)', 'unos 1,8 MN (400 000 lbf)'), fact('Built by', 'Fabricante', 'Northrop Grumman')],
  },
  {
    id: 'las-raceway', group: 'las', finish: 'gray', source: 'nasa',
    name: f('Tower raceway', 'Canaleta de la torre'),
    text: f('The fairing along the side of the tower that carries the wiring to its three motors.',
      'El carenado a lo largo de la torre que lleva el cableado a sus tres motores.'),
  },
  {
    id: 'las-adapter', group: 'las', finish: 'white', source: 'mixed',
    name: f('Tower adapter', 'Adaptador de la torre'),
    text: f('Joins the abort tower to the top of the fairing, which covers the capsule.',
      'Une la torre de escape a la parte superior del carenado que cubre la cápsula.'),
  },

  // ---------- Orion ----------
  {
    id: 'ogive', group: 'orion', finish: 'white', source: 'nasa',
    name: f('Ogive fairing', 'Carenado ojival'),
    text: f('Four panels that cover the crew module during the climb, shielding it from heat, air pressure and noise; a hatch in its side lets the crew in on the pad. It leaves together with the abort tower.',
      'Cuatro paneles que cubren el módulo de tripulación durante el ascenso y lo protegen del calor, la presión del aire y el ruido; una escotilla en su costado deja entrar a la tripulación en la plataforma. Se va junto con la torre de escape.'),
    facts: [fact('Panels', 'Paneles', '4'), fact('Built by', 'Fabricante', 'Lockheed Martin')],
  },
  {
    id: 'orion-cm', group: 'orion', finish: 'silver', source: 'mixed',
    name: f('Crew module', 'Módulo de tripulación'),
    text: f('The capsule where the astronauts ride, and the only part of the whole stack that comes back to Earth.',
      'La cápsula donde viajan los astronautas, y la única parte de todo el cohete que vuelve a la Tierra.'),
    facts: [fact('Diameter', 'Diámetro', '5 m (16.5 ft)', '5 m'), fact('Crew', 'Tripulación', 'up to 4', 'hasta 4'), fact('Habitable volume', 'Volumen habitable', 'about 9 m³', 'unos 9 m³'), fact('Built by', 'Fabricante', 'Lockheed Martin')],
  },
  {
    id: 'orion-heatshield', group: 'orion', finish: 'ablator', source: 'rebuilt',
    name: f('Heat shield', 'Escudo térmico'),
    text: f('Covered in Avcoat, a material that chars and wears away on purpose, carrying heat off with it as the capsule returns from the Moon at about 40,000 km/h.',
      'Cubierto de Avcoat, un material que se carboniza y se desgasta a propósito, llevándose el calor mientras la cápsula vuelve de la Luna a unos 40 000 km/h.'),
    facts: [fact('Diameter', 'Diámetro', '5 m'), fact('Re-entry heat', 'Calor en la reentrada', 'about 2,760 °C (5,000 °F)', 'unos 2760 °C'), fact('Material', 'Material', 'Avcoat ablator', 'ablativo Avcoat')],
  },
  {
    id: 'esm-fairing', group: 'orion', finish: 'white', source: 'nasa',
    name: f('Service module fairing', 'Carenado del módulo de servicio'),
    text: f('Three panels that protect the service module and its folded solar wings during the climb, then fall away once the air is thin.',
      'Tres paneles que protegen el módulo de servicio y sus alas solares plegadas durante el ascenso, y se sueltan cuando el aire ya es tenue.'),
    facts: [fact('Panels', 'Paneles', '3')],
  },
  {
    id: 'esm-body', group: 'orion', finish: 'gold', source: 'rebuilt',
    name: f('European Service Module', 'Módulo de Servicio Europeo'),
    text: f('Orion’s power plant: it carries the propellant, water, oxygen and nitrogen, keeps the capsule at the right temperature and pushes it to the Moon and back.',
      'La planta de energía de Orion: lleva el propelente, el agua, el oxígeno y el nitrógeno, mantiene la cápsula a la temperatura correcta y la empuja a la Luna y de vuelta.'),
    facts: [fact('Engines', 'Motores', '33 (1 main, 8 auxiliary, 24 attitude)', '33 (1 principal, 8 auxiliares, 24 de actitud)'), fact('Built by', 'Fabricante', 'Airbus, for ESA', 'Airbus, para la ESA')],
  },
  {
    id: 'esm-solar-arrays', group: 'orion', finish: 'panel', source: 'rebuilt',
    name: f('Solar array wings', 'Alas solares'),
    text: f('Four wings folded against the service module for launch. In space they open into an X about 19 m across.',
      'Cuatro alas plegadas contra el módulo de servicio para el lanzamiento. En el espacio se abren en una X de unos 19 m.'),
    facts: [fact('Wings', 'Alas', '4'), fact('Span, open', 'Envergadura abierta', 'about 19 m', 'unos 19 m'), fact('Power', 'Potencia', 'about 11 kW', 'unos 11 kW')],
  },
  {
    id: 'esm-engine', group: 'orion', finish: 'nozzle', source: 'rebuilt',
    name: f('Orion main engine', 'Motor principal de Orion'),
    text: f('A Space Shuttle orbital manoeuvring engine, refurbished. It made the burns that put Orion into lunar orbit and brought it home.',
      'Un motor de maniobras orbitales del transbordador espacial, reacondicionado. Hizo los encendidos que pusieron a Orion en órbita lunar y lo trajeron de vuelta.'),
    facts: [fact('Thrust', 'Empuje', '6,000 lbf (26.7 kN)', '26,7 kN (6000 lbf)')],
  },

  // ---------- upper stage and adapters ----------
  {
    id: 'osa', group: 'upper', finish: 'white', source: 'nasa',
    name: f('Orion stage adapter', 'Adaptador de Orion'),
    text: f('The ring that joins Orion to the upper stage. It also has room for small satellites riding along.',
      'El anillo que une Orion a la etapa superior. También tiene espacio para satélites pequeños que viajan de pasajeros.'),
  },
  {
    id: 'osa-cubesats', group: 'upper', finish: 'gold', source: 'rebuilt',
    name: f('CubeSats', 'CubeSats'),
    text: f('Artemis I carried ten shoebox-sized satellites inside the adapter and released them on the way to the Moon. Their positions here are illustrative.',
      'Artemis I llevó diez satélites del tamaño de una caja de zapatos dentro del adaptador y los soltó camino a la Luna. Sus posiciones aquí son ilustrativas.'),
    facts: [fact('On Artemis I', 'En Artemis I', '10')],
  },
  {
    id: 'lvsa', group: 'upper', finish: 'white', source: 'nasa',
    name: f('Launch vehicle stage adapter', 'Adaptador de etapa del vehículo'),
    text: f('The cone that narrows from the core stage to the upper stage, which it hides and protects during the climb.',
      'El cono que se estrecha desde la etapa central hasta la etapa superior, que esconde y protege durante el ascenso.'),
    facts: [fact('Height', 'Altura', '8.4 m (27.5 ft)', '8,4 m'), fact('Diameter', 'Diámetro', '8.4 m at the bottom, 5 m at the top', '8,4 m abajo, 5 m arriba')],
  },
  {
    id: 'icps-lh2', group: 'upper', finish: 'white', source: 'mixed',
    name: f('Upper stage hydrogen tank', 'Tanque de hidrógeno de la etapa superior'),
    text: f('The Interim Cryogenic Propulsion Stage, adapted from the second stage of the Delta IV. After the core stage drops away, it gives Orion the push out of Earth orbit towards the Moon.',
      'La etapa de propulsión criogénica interina, adaptada de la segunda etapa del Delta IV. Cuando cae la etapa central, le da a Orion el empujón para salir de la órbita terrestre hacia la Luna.'),
    facts: [fact('Diameter', 'Diámetro', '5 m'), fact('Built by', 'Fabricante', 'United Launch Alliance and Boeing', 'United Launch Alliance y Boeing')],
  },
  {
    id: 'icps-lox', group: 'upper', finish: 'gray', source: 'mixed',
    name: f('Upper stage oxygen tank', 'Tanque de oxígeno de la etapa superior'),
    text: f('A smaller tank of liquid oxygen hanging under the hydrogen tank.', 'Un tanque más pequeño de oxígeno líquido que cuelga bajo el de hidrógeno.'),
  },
  {
    id: 'rl10', group: 'upper', finish: 'nozzle', source: 'rebuilt',
    name: f('RL10B-2 engine', 'Motor RL10B-2'),
    text: f('The upper stage’s single engine, burning hydrogen and oxygen. Its nozzle extension slides out once in space.',
      'El único motor de la etapa superior, que quema hidrógeno y oxígeno. La extensión de su tobera se despliega ya en el espacio.'),
    facts: [fact('Thrust', 'Empuje', '24,750 lbf (110 kN)', '110 kN (24 750 lbf)')],
  },

  // ---------- core stage ----------
  {
    id: 'core-fwd-skirt', group: 'core', finish: 'foam', source: 'rebuilt',
    name: f('Forward skirt', 'Faldón delantero'),
    text: f('The top of the core stage. It houses the flight computers and avionics that fly the whole rocket.',
      'La parte superior de la etapa central. Aloja las computadoras de vuelo y la aviónica que pilotan todo el cohete.'),
  },
  {
    id: 'core-flight-computers', group: 'core', finish: 'dark', source: 'rebuilt',
    name: f('Flight computers', 'Computadoras de vuelo'),
    text: f('Three computers in the forward skirt fly the whole rocket for the first eight minutes, until the core stage separates. Each one processes the data and decides what the rocket does; at least two of the three must work perfectly at all times. They command the engines and the boosters and share their data with Orion and the ground. Their size and place on the wall here are schematic.',
      'Tres computadoras en el faldón delantero pilotan todo el cohete durante los primeros ocho minutos, hasta que se separa la etapa central. Cada una procesa los datos y decide qué hace el cohete; al menos dos de las tres deben funcionar perfectamente en todo momento. Dan órdenes a los motores y a los propulsores y comparten sus datos con Orion y con tierra. Su tamaño y su lugar en la pared aquí son esquemáticos.'),
    facts: [fact('Computers', 'Computadoras', '3, at least 2 must agree', '3, al menos 2 deben funcionar'), fact('Flight software', 'Software de vuelo', 'written at NASA Marshall', 'escrito en NASA Marshall'), fact('From Block 1B', 'Desde el Bloque 1B', 'move to the upper stage', 'pasan a la etapa superior')],
  },
  {
    id: 'core-inu', group: 'core', finish: 'gray', source: 'rebuilt',
    name: f('Inertial navigation unit', 'Unidad de navegación inercial'),
    text: f('The core stage carries a redundant inertial navigation unit, which measures the rocket’s motion so the flight computers know where it is going. NASA does not say where it is mounted: it sits next to the flight computers in the model, and its size is schematic.',
      'La etapa central lleva una unidad de navegación inercial redundante, que mide el movimiento del cohete para que las computadoras de vuelo sepan hacia dónde va. La NASA no dice dónde va montada: en el modelo está junto a las computadoras de vuelo y su tamaño es esquemático.'),
    facts: [fact('Redundancy', 'Redundancia', 'redundant unit', 'unidad redundante'), fact('Place here', 'Ubicación aquí', 'schematic', 'esquemática')],
  },
  {
    id: 'lox-fwd-dome', group: 'core', finish: 'silver', source: 'rebuilt',
    name: f('Oxygen tank forward dome', 'Domo delantero del tanque de oxígeno'),
    text: f('Closes the top of the oxygen tank, inside the forward skirt. The stage has four domes like it, one at each end of each tank.',
      'Cierra la parte superior del tanque de oxígeno, dentro del faldón delantero. La etapa tiene cuatro domos como este, uno en cada extremo de cada tanque.'),
    facts: [fact('Built from', 'Hecho de', '12 gore panels, friction-stir welded', '12 gajos soldados por fricción-agitación'), fact('Shape here', 'Forma aquí', 'schematic', 'esquemática')],
  },
  {
    id: 'core-lox-tank', group: 'core', finish: 'foam', source: 'rebuilt',
    name: f('Liquid oxygen tank barrels', 'Barriles del tanque de oxígeno líquido'),
    text: f('The oxygen tank’s wall is two welded barrels, each built from eight aluminium panels. Together with its domes it holds the oxidiser for the four engines, under orange foam that keeps the propellant cold and ice off the outside.',
      'La pared del tanque de oxígeno son dos barriles soldados, cada uno armado con ocho paneles de aluminio. Junto con sus domos guarda el oxidante de los cuatro motores, bajo espuma naranja que mantiene frío el propelente y evita que se forme hielo afuera.'),
    facts: [fact('Tank holds', 'El tanque guarda', '196,000 gal (742,000 L)', '742 000 L'), fact('Temperature', 'Temperatura', '−183 °C (−297 °F)', '−183 °C'), fact('Material', 'Material', 'aluminium 2219', 'aluminio 2219')],
  },
  {
    id: 'lox-aft-dome', group: 'core', finish: 'silver', source: 'rebuilt',
    name: f('Oxygen tank aft dome', 'Domo trasero del tanque de oxígeno'),
    text: f('The bottom of the oxygen tank, hanging into the intertank. The oxygen leaves the tank through it, into the two feedlines.',
      'El fondo del tanque de oxígeno, que cuelga dentro del intertanque. El oxígeno sale del tanque por él, hacia las dos líneas de alimentación.'),
    facts: [fact('Built from', 'Hecho de', '12 gore panels, friction-stir welded', '12 gajos soldados por fricción-agitación'), fact('Shape here', 'Forma aquí', 'schematic', 'esquemática')],
  },
  {
    id: 'lox-outlets', group: 'core', finish: 'foam', source: 'rebuilt',
    name: f('Oxygen tank outlets', 'Salidas del tanque de oxígeno'),
    text: f('The pipes that take the oxygen from the tank’s aft dome out through the intertank wall, where they turn down into the two feedlines. Their routing here is schematic.',
      'Los tubos que llevan el oxígeno desde el domo trasero del tanque a través de la pared del intertanque, donde bajan hacia las dos líneas de alimentación. Su recorrido aquí es esquemático.'),
  },
  {
    id: 'intertank', group: 'core', finish: 'foam', source: 'mixed',
    name: f('Intertank', 'Intertanque'),
    text: f('The ring between the two tanks, stiffened by stringers. It is the only bolted section of the core, and where the boosters push the rocket up through their forward attachments. Avionics are housed inside it.',
      'El anillo entre los dos tanques, reforzado con largueros. Es la única sección atornillada de la etapa y donde los propulsores empujan el cohete a través de sus uniones delanteras. Dentro van equipos de aviónica.'),
    facts: [fact('Panels', 'Paneles', '8'), fact('Fasteners', 'Sujetadores', 'more than 7,500', 'más de 7500')],
  },
  {
    id: 'intertank-thrust-beam', group: 'core', finish: 'metal', source: 'rebuilt',
    name: f('Intertank thrust beam', 'Viga de empuje del intertanque'),
    text: f('A single beam across the intertank, between the two boosters’ forward attachments. With the thickened intertank around it, it carries the boosters’ push into the stage: at liftoff they provide more than three quarters of the thrust. Its section here is schematic.',
      'Una sola viga que cruza el intertanque, entre las uniones delanteras de los dos propulsores. Junto con el intertanque reforzado que la rodea, lleva el empuje de los propulsores a la etapa: al despegar ellos dan más de tres cuartos del empuje. Su sección aquí es esquemática.'),
  },
  {
    id: 'intertank-avionics', group: 'core', finish: 'gray', source: 'rebuilt',
    name: f('Intertank avionics', 'Aviónica del intertanque'),
    text: f('NASA says part of the core stage’s avionics is spread through the intertank, but does not list the boxes. The model shows four schematic racks on the wall, clear of the thrust beam and the oxygen outlets.',
      'La NASA dice que parte de la aviónica de la etapa central está repartida en el intertanque, pero no detalla las cajas. El modelo muestra cuatro bastidores esquemáticos en la pared, sin tocar la viga de empuje ni las salidas de oxígeno.'),
    facts: [fact('Racks here', 'Bastidores aquí', '4, schematic', '4, esquemáticos')],
  },
  {
    id: 'lh2-fwd-dome', group: 'core', finish: 'silver', source: 'rebuilt',
    name: f('Hydrogen tank forward dome', 'Domo delantero del tanque de hidrógeno'),
    text: f('Closes the top of the hydrogen tank, inside the intertank, just below the thrust beam.',
      'Cierra la parte superior del tanque de hidrógeno, dentro del intertanque, justo debajo de la viga de empuje.'),
    facts: [fact('Built from', 'Hecho de', '12 gore panels, friction-stir welded', '12 gajos soldados por fricción-agitación'), fact('Shape here', 'Forma aquí', 'schematic', 'esquemática')],
  },
  {
    id: 'core-lh2-tank', group: 'core', finish: 'foam', source: 'rebuilt',
    name: f('Liquid hydrogen tank barrels', 'Barriles del tanque de hidrógeno líquido'),
    text: f('The largest part of the rocket: five welded barrels, each built from eight aluminium panels. Hydrogen is so light that its tank is more than twice as long as the oxygen tank for the same burn. Filled, the tank shrinks about 15 cm in length from the cold.',
      'La pieza más grande del cohete: cinco barriles soldados, cada uno armado con ocho paneles de aluminio. El hidrógeno es tan liviano que su tanque mide más del doble que el de oxígeno para el mismo encendido. Lleno, el tanque se encoge unos 15 cm de largo por el frío.'),
    facts: [fact('Barrel height', 'Alto de cada barril', '22 ft (6.7 m)', '6,7 m'), fact('Tank holds', 'El tanque guarda', '537,000 gal (2.03 million L)', '2,03 millones de L'), fact('Temperature', 'Temperatura', '−253 °C (−423 °F)', '−253 °C'), fact('Tank length', 'Largo del tanque', 'about 40 m (130 ft)', 'unos 40 m')],
  },
  {
    id: 'lh2-aft-dome', group: 'core', finish: 'silver', source: 'rebuilt',
    name: f('Hydrogen tank aft dome', 'Domo trasero del tanque de hidrógeno'),
    text: f('The bottom of the hydrogen tank, bulging down into the engine section above the thrust structure. The hydrogen for the four engines leaves the tank here.',
      'El fondo del tanque de hidrógeno, que baja hacia la sección de motores sobre la estructura de empuje. El hidrógeno para los cuatro motores sale del tanque por aquí.'),
    facts: [fact('Built from', 'Hecho de', '12 gore panels, friction-stir welded', '12 gajos soldados por fricción-agitación'), fact('Shape here', 'Forma aquí', 'schematic', 'esquemática')],
  },
  {
    id: 'core-engine-section', group: 'core', finish: 'foam', source: 'mixed',
    name: f('Engine section', 'Sección de motores'),
    text: f('The bottom barrel of the core stage. It holds the four RS-25s on its thrust structure, their hydraulics and the aft attachments of the boosters. Outside it is covered in sheets of P50 cork, painted white with Hypalon on the parts most exposed to heat.',
      'El barril inferior de la etapa central. Sostiene los cuatro RS-25 sobre su estructura de empuje, su hidráulica y las uniones traseras de los propulsores. Por fuera lo cubren láminas de corcho P50, pintadas de blanco con Hypalon en las zonas más expuestas al calor.'),
    facts: [fact('Insulation', 'Aislante', 'P50 cork (ground cork and phenolic binder)', 'corcho P50 (corcho molido y aglutinante fenólico)'), fact('Built by', 'Fabricante', 'Boeing')],
  },
  {
    id: 'thrust-structure', group: 'core', finish: 'metal', source: 'rebuilt',
    name: f('Engine thrust structure', 'Estructura de empuje de los motores'),
    text: f('A frame bolted together inside the engine section. Each RS-25 hangs from an attachment point at its base and pushes the whole rocket through it; the hydraulics that steer the engines sit on top of it. Its shape here is schematic.',
      'Un armazón apernado dentro de la sección de motores. Cada RS-25 cuelga de un punto de unión en su base y empuja todo el cohete a través de él; la hidráulica que orienta los motores va encima. Su forma aquí es esquemática.'),
  },
  {
    id: 'tvc-platform', group: 'core', finish: 'gray', source: 'rebuilt',
    name: f('Thrust vector control platforms', 'Plataformas de control vectorial'),
    text: f('Four identical platforms on top of the thrust structure, one per engine. Each carries an independent hydraulic system that moves its engine’s two actuators and can also take over one actuator of a neighbouring engine.',
      'Cuatro plataformas idénticas sobre la estructura de empuje, una por motor. Cada una lleva un sistema hidráulico independiente que mueve los dos actuadores de su motor y puede tomar también uno de un motor vecino.'),
    facts: [fact('Hydraulic systems', 'Sistemas hidráulicos', '4, one per engine', '4, uno por motor')],
  },
  {
    id: 'capu', group: 'core', finish: 'silver', source: 'rebuilt',
    name: f('Core auxiliary power units', 'Unidades de potencia auxiliar'),
    text: f('Derived from the Space Shuttle orbiter’s APUs, which burned hydrazine. Here the turbine is spun by helium on the ground and in flight by hydrogen gas tapped from the RS-25s’ tank-pressurization line, and it drives a hydraulic pump. Its exhaust then cools the hydraulic fluid in a heat exchanger.',
      'Derivadas de las APU del orbitador del transbordador, que quemaban hidracina. Aquí la turbina la mueve helio en tierra y, en vuelo, hidrógeno gaseoso tomado de la línea de presurización de los RS-25, y acciona una bomba hidráulica. Su escape enfría luego el fluido hidráulico en un intercambiador de calor.'),
    facts: [fact('Per hydraulic system', 'Por sistema hidráulico', '1'), fact('Heritage', 'Herencia', 'Space Shuttle APU', 'APU del transbordador')],
  },
  {
    id: 'helium-bottles', group: 'core', finish: 'silver', source: 'rebuilt',
    name: f('Helium pressure vessels', 'Recipientes de helio a presión'),
    text: f('Five composite-overwrapped bottles of helium inside the engine section. The helium keeps the stage’s pneumatic system under pressure, which opens and closes valves. Their size and place here are schematic.',
      'Cinco botellas de helio con envoltura de material compuesto dentro de la sección de motores. El helio mantiene a presión el sistema neumático de la etapa, que abre y cierra válvulas. Su tamaño y ubicación aquí son esquemáticos.'),
    facts: [fact('Bottles', 'Botellas', '5')],
  },
  {
    id: 'engine-section-avionics', group: 'core', finish: 'gray', source: 'rebuilt',
    name: f('Engine section avionics', 'Aviónica de la sección de motores'),
    text: f('NASA says the engine section houses the avionics used to steer the engines, among the rest of the stage’s avionics. Which boxes they are and where they sit is not published: the model shows two schematic racks on the wall, above the thrust structure.',
      'La NASA dice que la sección de motores aloja la aviónica que orienta los motores, entre el resto de la aviónica de la etapa. Qué cajas son y dónde van no está publicado: el modelo muestra dos bastidores esquemáticos en la pared, sobre la estructura de empuje.'),
    facts: [fact('Racks here', 'Bastidores aquí', '2, schematic', '2, esquemáticos')],
  },
  {
    id: 'core-heat-shield', group: 'core', finish: 'ablator', source: 'rebuilt',
    name: f('Base heat shield', 'Escudo térmico de la base'),
    text: f('Closes the bottom of the stage around the engines and takes the heat of four engines and two boosters firing just below. It is P50 cork ablator bonded to a backing structure: the cork chars and wears away slowly instead of letting the heat through.',
      'Cierra el fondo de la etapa alrededor de los motores y recibe el calor de cuatro motores y dos propulsores encendidos justo debajo. Es corcho ablativo P50 pegado a una estructura de respaldo: el corcho se carboniza y se desgasta despacio en vez de dejar pasar el calor.'),
    facts: [fact('Material', 'Material', 'P50 cork ablator', 'corcho ablativo P50')],
  },
  {
    id: 'boattail', group: 'core', finish: 'white', source: 'nasa',
    name: f('Boat-tail', 'Cola de bote'),
    text: f('A fairing fitted to the end of the engine section. The engines go through openings in it, and it covers most of their critical systems from the airflow and the heat at the base. NASA’s model builds it in four quarters, one around each engine.',
      'Un carenado que se monta al final de la sección de motores. Los motores pasan por aberturas en él, y cubre la mayoría de sus sistemas críticos del flujo de aire y del calor de la base. El modelo de la NASA lo arma en cuatro cuartos, uno alrededor de cada motor.'),
    facts: [fact('Insulation', 'Aislante', 'P50 cork, Hypalon paint', 'corcho P50, pintura Hypalon')],
  },
  {
    id: 'engine-heat-shield', group: 'core', finish: 'gray', source: 'nasa',
    name: f('Engine-mounted heat shields', 'Escudos térmicos de los motores'),
    text: f('The collar of thermal blanket around each engine where it leaves the boat-tail. It moves with the engine and protects its turbopumps and steering actuators from the hot exhaust that swirls back up at the base.',
      'El collar de manta térmica alrededor de cada motor donde sale de la cola de bote. Se mueve con el motor y protege sus turbobombas y actuadores de dirección del escape caliente que se arremolina en la base.'),
    facts: [fact('Material', 'Material', 'thermal blanket', 'manta térmica')],
  },
  {
    id: 'lox-feedline', group: 'core', finish: 'foam', source: 'mixed',
    name: f('Liquid oxygen feedline', 'Línea de alimentación de oxígeno'),
    text: f('Two large pipes, called downcomers, carry oxygen down the outside of the hydrogen tank to the engines. In the engine section they split into four.',
      'Dos tubos grandes, llamados downcomers, bajan el oxígeno por fuera del tanque de hidrógeno hasta los motores. En la sección de motores se dividen en cuatro.'),
    facts: [fact('Lines', 'Líneas', '2'), fact('In the model', 'En el modelo', 'NASA’s clamps and fairings; pipes rebuilt', 'abrazaderas y carenados de la NASA; tubos reconstruidos')],
  },
  {
    id: 'lox-engine-feedlines', group: 'core', finish: 'metal', source: 'rebuilt',
    name: f('Engine oxygen lines', 'Líneas de oxígeno a los motores'),
    text: f('Inside the engine section each downcomer splits in two, so every RS-25 gets its own oxygen line, ending at its low-pressure oxygen pump. The oxygen arrives colder than the engines were designed for, so heaters warm it near the engine inlets. Routing and pipe size here are schematic.',
      'Dentro de la sección de motores cada downcomer se divide en dos, así que cada RS-25 recibe su propia línea de oxígeno, que termina en su bomba de oxígeno de baja presión. El oxígeno llega más frío de lo previsto en el diseño de los motores, por lo que unos calentadores lo templan cerca de las entradas. El recorrido y el diámetro aquí son esquemáticos.'),
    facts: [fact('Lines', 'Líneas', '4, two per downcomer', '4, dos por downcomer'), fact('Routing here', 'Recorrido aquí', 'schematic', 'esquemático')],
  },
  {
    id: 'lox-prevalves', group: 'core', finish: 'gray', source: 'rebuilt',
    name: f('Oxygen prevalves', 'Preválvulas de oxígeno'),
    text: f('One valve in each engine’s oxygen line that keeps the propellant away from the engine until it is needed, and can cut it off again. Their shape and height here are schematic.',
      'Una válvula en la línea de oxígeno de cada motor que mantiene el propelente lejos del motor hasta que hace falta, y puede volver a cortarlo. Su forma y altura aquí son esquemáticas.'),
    facts: [fact('Valves', 'Válvulas', '4, one per engine', '4, una por motor')],
  },
  {
    id: 'lh2-aft-manifold', group: 'core', finish: 'metal', source: 'rebuilt',
    name: f('Hydrogen aft manifold', 'Colector trasero de hidrógeno'),
    text: f('The outlet at the low point of the hydrogen tank’s aft dome. From it run the four hydrogen lines to the engines, and the line that fills and drains the tank on the pad (not modelled). Its shape here is schematic.',
      'La salida en el punto más bajo del domo trasero del tanque de hidrógeno. De ella parten las cuatro líneas de hidrógeno a los motores y la línea que llena y vacía el tanque en la plataforma (no modelada). Su forma aquí es esquemática.'),
  },
  {
    id: 'lh2-engine-feedlines', group: 'core', finish: 'metal', source: 'rebuilt',
    name: f('Engine hydrogen lines', 'Líneas de hidrógeno a los motores'),
    text: f('Four lines, one per RS-25, from the aft manifold to each engine’s low-pressure fuel pump. Unlike the shuttle, SLS dropped the system that kept hydrogen circulating through these lines before launch. Routing and pipe size here are schematic.',
      'Cuatro líneas, una por RS-25, desde el colector trasero hasta la bomba de combustible de baja presión de cada motor. A diferencia del transbordador, el SLS eliminó el sistema que hacía recircular el hidrógeno por estas líneas antes del lanzamiento. El recorrido y el diámetro aquí son esquemáticos.'),
    facts: [fact('Lines', 'Líneas', '4'), fact('Routing here', 'Recorrido aquí', 'schematic', 'esquemático')],
  },
  {
    id: 'lh2-prevalves', group: 'core', finish: 'gray', source: 'rebuilt',
    name: f('Hydrogen prevalves', 'Preválvulas de hidrógeno'),
    text: f('One valve in each engine’s hydrogen line that isolates the engine from the tank when needed. Their shape and height here are schematic.',
      'Una válvula en la línea de hidrógeno de cada motor que aísla el motor del tanque cuando hace falta. Su forma y altura aquí son esquemáticas.'),
    facts: [fact('Valves', 'Válvulas', '4, one per engine', '4, una por motor')],
  },
  {
    id: 'press-line', group: 'core', finish: 'foam', source: 'nasa',
    name: f('Pressurisation line', 'Línea de presurización'),
    text: f('Carries gas up to the tops of the tanks to keep them pressurised as they empty.',
      'Sube gas a la parte alta de los tanques para mantenerlos presurizados mientras se vacían.'),
  },
  {
    id: 'core-raceway', group: 'core', finish: 'foam', source: 'nasa',
    name: f('Systems raceway', 'Canaleta de sistemas'),
    text: f('The tunnel of cables and lines that runs the length of the stage, connecting the avionics at the top to the engines at the bottom.',
      'El túnel de cables y líneas que recorre toda la etapa y conecta la aviónica de arriba con los motores de abajo.'),
  },
  {
    id: 'tsm-umbilicals', group: 'core', finish: 'gray', source: 'nasa',
    name: f('Tail service mast plates', 'Placas de los mástiles de servicio de cola'),
    text: f('Where the two tail service masts of the launch tower plug in to load propellant. At liftoff they pull away and retract.',
      'Donde se conectan los dos mástiles de servicio de cola de la torre de lanzamiento para cargar propelente. Al despegar se sueltan y se retraen.'),
  },
  {
    id: 'cameras', group: 'core', finish: 'dark', source: 'nasa',
    name: f('Ascent cameras', 'Cámaras de ascenso'),
    text: f('Small camera housings that film the climb, booster separation and the engines.',
      'Pequeñas carcasas de cámara que filman el ascenso, la separación de los propulsores y los motores.'),
  },

  // ---------- RS-25 engines ----------
  // NASA's model has the nozzle and everything on its outside; the parts above it are rebuilt from published sizes,
  // with the layout around the engine's axis simplified.
  {
    id: 'rs25-nozzle', group: 'engines', finish: 'nozzle', source: 'nasa',
    name: f('RS-25 nozzle', 'Tobera del RS-25'),
    text: f('Built from 1,080 thin tubes brazed side by side. Liquid hydrogen flows through them before it is burned, cooling the nozzle from the inside. The RS-25 flew the Space Shuttle; all four on Artemis I had flown Shuttle missions.',
      'Hecha de 1080 tubos delgados soldados lado a lado. El hidrógeno líquido pasa por ellos antes de quemarse y enfría la tobera desde adentro. El RS-25 impulsó el transbordador espacial; los cuatro de Artemis I ya habían volado en misiones del transbordador.'),
    facts: [
      fact('Coolant tubes', 'Tubos de refrigeración', '1,080', '1080'),
      fact('Expansion ratio', 'Razón de expansión', '69:1'),
      fact('Length · exit', 'Largo · salida', '3.1 m · 2.3 m wide', '3,1 m · 2,3 m de ancho'),
      fact('Engine thrust, sea level', 'Empuje del motor, nivel del mar', '1.86 MN (418,000 lbf)', '1,86 MN (418 000 lbf)'),
      fact('Built by', 'Fabricante', 'Aerojet Rocketdyne'),
    ],
  },
  {
    id: 'rs25-aft-manifold', group: 'engines', finish: 'metal', source: 'nasa',
    name: f('Aft manifold', 'Colector de popa'),
    text: f('The thick ring at the nozzle’s rim. Hydrogen brought down by the feed lines enters the coolant tubes here and flows up the nozzle toward the engine.',
      'El anillo grueso en el borde de la tobera. El hidrógeno que bajan las líneas de alimentación entra aquí a los tubos de refrigeración y sube por la tobera hacia el motor.'),
  },
  {
    id: 'rs25-hatbands', group: 'engines', finish: 'metal', source: 'nasa',
    name: f('Hatbands', 'Anillos de refuerzo'),
    text: f('Rings around the nozzle that keep it round under the loads of firing.',
      'Anillos alrededor de la tobera que la mantienen redonda bajo las cargas del encendido.'),
    facts: [fact('Per nozzle, in the model', 'Por tobera, en el modelo', '8')],
  },
  {
    id: 'rs25-feed-ducts', group: 'engines', finish: 'copper', source: 'nasa',
    name: f('Coolant feed lines', 'Líneas de alimentación del refrigerante'),
    text: f('The lines that carry liquid hydrogen down the outside of the nozzle to the aft manifold at its rim. NASA’s model gives each nozzle four, each held by five clamps.',
      'Las líneas que bajan hidrógeno líquido por el exterior de la tobera hasta el colector de popa, en su borde. El modelo de la NASA le da cuatro a cada tobera, cada una sujeta por cinco abrazaderas.'),
  },
  {
    id: 'rs25-lines', group: 'engines', finish: 'copper', source: 'nasa',
    name: f('Drain lines and fittings', 'Líneas de drenaje y accesorios'),
    text: f('Smaller lines, brackets and fittings on the nozzle wall, among them its drain lines. On Shuttle flights the drain lines and the hatbands wore insulation against the heat of the climb and of re-entry.',
      'Líneas menores, soportes y accesorios en la pared de la tobera, entre ellos sus líneas de drenaje. En los vuelos del transbordador, las líneas de drenaje y los anillos de refuerzo llevaban aislante contra el calor del ascenso y de la reentrada.'),
  },
  {
    id: 'rs25-mcc', group: 'engines', finish: 'copper', source: 'rebuilt',
    name: f('Main combustion chamber', 'Cámara de combustión principal'),
    text: f('Where hydrogen and oxygen burn, at about 3,300 °C. Its copper-alloy liner has around 390 channels machined into it, and hydrogen flowing through them keeps the wall from melting. The narrow throat, 26 cm across, is where the gas reaches the speed of sound.',
      'Donde arden el hidrógeno y el oxígeno, a unos 3300 °C. Su revestimiento de aleación de cobre tiene unos 390 canales mecanizados, y el hidrógeno que corre por ellos evita que la pared se funda. En la garganta, de 26 cm de ancho, el gas alcanza la velocidad del sonido.'),
    facts: [
      fact('Pressure', 'Presión', '20.6 MPa (2,994 psi)', '20,6 MPa (2994 psi)'),
      fact('Cooling channels', 'Canales de refrigeración', 'about 390', 'unos 390'),
      fact('Liner', 'Revestimiento', 'NARloy-Z (copper, silver, zirconium)', 'NARloy-Z (cobre, plata, circonio)'),
    ],
  },
  {
    id: 'rs25-hgm', group: 'engines', finish: 'metal', source: 'rebuilt',
    name: f('Hot-gas manifold and main injector', 'Colector de gases calientes e inyector principal'),
    text: f('The backbone of the engine, to which the preburners, the fuel turbopump and the injector are welded or bolted. The hot gas from both turbines flows through it into the main injector, which sprays it into the chamber together with the oxygen. Hydrogen running between its double walls keeps it cool.',
      'La columna del motor, a la que van soldados o apernados los prequemadores, la turbobomba de combustible y el inyector. El gas caliente de ambas turbinas pasa por él hacia el inyector principal, que lo rocía en la cámara junto con el oxígeno. El hidrógeno que corre entre sus dobles paredes lo mantiene frío.'),
    facts: [fact('Mixture, oxygen to hydrogen', 'Mezcla, oxígeno a hidrógeno', '6.03 : 1 by mass', '6,03 : 1 en masa')],
  },
  {
    id: 'rs25-gimbal', group: 'engines', finish: 'silver', source: 'rebuilt',
    name: f('Gimbal bearing', 'Cardán'),
    text: f('The joint at the top of the engine. All of the engine’s thrust passes through it into the core stage, and it lets the engine swivel so the rocket can steer.',
      'La articulación en lo alto del motor. Todo el empuje del motor pasa por ella hacia la etapa central, y deja que el motor gire para que el cohete pueda maniobrar.'),
    facts: [fact('Thrust through it, in vacuum', 'Empuje que transmite, en vacío', '2.28 MN (512,300 lbf)', '2,28 MN (512 300 lbf)')],
  },
  {
    id: 'rs25-fuel-preburner', group: 'engines', finish: 'metal', source: 'rebuilt',
    name: f('Fuel preburner', 'Prequemador de combustible'),
    text: f('A small combustion chamber that burns a little oxygen with plenty of hydrogen. Its hot, fuel-rich gas spins the turbine of the high-pressure fuel turbopump beneath it, then goes on to the main chamber to finish burning.',
      'Una pequeña cámara de combustión que quema un poco de oxígeno con mucho hidrógeno. Su gas caliente y rico en combustible hace girar la turbina de la turbobomba de combustible de alta presión que tiene debajo, y luego sigue a la cámara principal para terminar de arder.'),
  },
  {
    id: 'rs25-hpftp', group: 'engines', finish: 'silver', source: 'rebuilt',
    name: f('High-pressure fuel turbopump', 'Turbobomba de combustible de alta presión'),
    text: f('Takes liquid hydrogen at 1.9 MPa and delivers it at 45 MPa, through three pump stages on one shaft driven by a two-stage turbine.',
      'Recibe hidrógeno líquido a 1,9 MPa y lo entrega a 45 MPa, con tres etapas de bombeo en un mismo eje movido por una turbina de dos etapas.'),
    facts: [
      fact('Speed', 'Velocidad', 'about 35,360 rpm', 'unas 35 360 rpm'),
      fact('Power', 'Potencia', '71,140 hp (53 MW)', '71 140 hp (53 MW)'),
      fact('Size', 'Tamaño', 'about 55 × 110 cm', 'unos 55 × 110 cm'),
    ],
  },
  {
    id: 'rs25-ox-preburner', group: 'engines', finish: 'metal', source: 'rebuilt',
    name: f('Oxidizer preburner', 'Prequemador de oxidante'),
    text: f('The smaller of the two preburners. Its fuel-rich gas drives the turbine of the high-pressure oxygen turbopump; how much oxygen it gets sets how hard the engine pushes.',
      'El menor de los dos prequemadores. Su gas rico en combustible mueve la turbina de la turbobomba de oxígeno de alta presión; cuánto oxígeno recibe fija con cuánta fuerza empuja el motor.'),
  },
  {
    id: 'rs25-hpotp', group: 'engines', finish: 'silver', source: 'rebuilt',
    name: f('High-pressure oxidizer turbopump', 'Turbobomba de oxidante de alta presión'),
    text: f('Raises liquid oxygen from 2.9 to 30 MPa. A second, smaller pump on the same shaft pushes part of it to 51 MPa to feed the preburners.',
      'Eleva el oxígeno líquido de 2,9 a 30 MPa. Una segunda bomba, más pequeña, en el mismo eje lleva parte de él a 51 MPa para alimentar los prequemadores.'),
    facts: [
      fact('Speed', 'Velocidad', 'about 28,120 rpm', 'unas 28 120 rpm'),
      fact('Power', 'Potencia', '23,260 hp (17 MW)', '23 260 hp (17 MW)'),
      fact('Size', 'Tamaño', 'about 60 × 90 cm', 'unos 60 × 90 cm'),
    ],
  },
  {
    id: 'rs25-lpftp', group: 'engines', finish: 'gray', source: 'rebuilt',
    name: f('Low-pressure fuel turbopump', 'Turbobomba de combustible de baja presión'),
    text: f('Raises the hydrogen coming from the tank from 0.2 to 1.9 MPa, so the high-pressure pump can take it without the liquid boiling into bubbles at its blades. Its turbine is driven by hydrogen gas.',
      'Eleva el hidrógeno que llega del tanque de 0,2 a 1,9 MPa, para que la bomba de alta presión pueda tomarlo sin que el líquido hierva en burbujas en sus álabes. Su turbina la mueve hidrógeno gaseoso.'),
    facts: [fact('Speed', 'Velocidad', 'about 16,185 rpm', 'unas 16 185 rpm'), fact('Size', 'Tamaño', 'about 45 × 60 cm', 'unos 45 × 60 cm')],
  },
  {
    id: 'rs25-lpotp', group: 'engines', finish: 'gray', source: 'rebuilt',
    name: f('Low-pressure oxidizer turbopump', 'Turbobomba de oxidante de baja presión'),
    text: f('Raises the oxygen coming from the tank from 0.7 to 2.9 MPa. Its six-stage turbine is driven by liquid oxygen tapped from the high-pressure pump.',
      'Eleva el oxígeno que llega del tanque de 0,7 a 2,9 MPa. Su turbina de seis etapas la mueve oxígeno líquido tomado de la bomba de alta presión.'),
    facts: [fact('Speed', 'Velocidad', 'about 5,150 rpm', 'unas 5150 rpm'), fact('Size', 'Tamaño', 'about 45 × 45 cm', 'unos 45 × 45 cm')],
  },
  {
    id: 'rs25-valves', group: 'engines', finish: 'gold', source: 'rebuilt',
    name: f('Propellant valves', 'Válvulas de propelente'),
    text: f('Five hydraulically driven valves run the engine: main oxidizer, main fuel, chamber coolant, and one oxygen valve on each preburner. The two preburner valves set the thrust and keep the mixture at 6.03 to 1. Where they sit here is schematic.',
      'Cinco válvulas hidráulicas manejan el motor: oxidante principal, combustible principal, refrigerante de la cámara y una válvula de oxígeno en cada prequemador. Las dos de los prequemadores fijan el empuje y mantienen la mezcla en 6,03 a 1. Su ubicación aquí es esquemática.'),
    facts: [fact('Per engine', 'Por motor', '5')],
  },
  {
    id: 'rs25-controller', group: 'engines', finish: 'dark', source: 'rebuilt',
    name: f('Engine controller', 'Controlador del motor'),
    text: f('The computer mounted on each engine. It moves every valve and watches the engine’s sensors through two independent channels: if one fails the other takes over, and if that one fails too it shuts the engine down safely.',
      'La computadora montada en cada motor. Mueve todas las válvulas y vigila los sensores del motor con dos canales independientes: si uno falla toma el control el otro, y si ese también falla apaga el motor de forma segura.'),
    facts: [fact('Channels', 'Canales', '2, each with two processors', '2, cada uno con dos procesadores')],
  },
  {
    id: 'rs25-tvc', group: 'engines', finish: 'silver', source: 'rebuilt',
    name: f('Steering actuators', 'Actuadores de dirección'),
    text: f('Two hydraulic rams per engine, one for pitch and one for yaw, push and pull it on its gimbal. Swivelling all four engines together is how the core stage steers. On the first core stages they are reused Space Shuttle actuators.',
      'Dos pistones hidráulicos por motor, uno para cabeceo y otro para guiñada, lo empujan y lo tiran sobre su cardán. Girando los cuatro motores a la vez es como maniobra la etapa central. En las primeras etapas centrales son actuadores reutilizados del transbordador.'),
    facts: [fact('Per engine', 'Por motor', '2'), fact('Type', 'Tipo', 'Shuttle-heritage Type III', 'Tipo III, herencia del transbordador')],
  },

  // ---------- boosters ----------
  {
    id: 'srb-nose', group: 'boosters', finish: 'white', source: 'rebuilt',
    name: f('Booster nose cone', 'Cono del propulsor'),
    text: f('The nose cone and frustum on top of each booster, shaped to cut through the air beside the core stage.',
      'El cono y el tronco de cono en la punta de cada propulsor, con forma para cortar el aire junto a la etapa central.'),
  },
  {
    id: 'srb-rivets', group: 'boosters', finish: 'gray', source: 'nasa',
    name: f('Frustum rivets', 'Remaches del cono'),
    text: f('The rivets that hold the nose frustum’s panels together. NASA’s model has every one: 1,851 on each booster.',
      'Los remaches que unen los paneles del tronco de cono. El modelo de NASA los tiene todos: 1851 en cada propulsor.'),
    facts: [fact('Per booster', 'Por propulsor', '1,851', '1851')],
  },
  {
    id: 'srb-fwd-bsm', group: 'boosters', finish: 'gray', source: 'nasa',
    name: f('Forward separation motors', 'Motores de separación delanteros'),
    text: f('Four small solid motors in the nose. About two minutes after launch, when the boosters burn out, they fire to push the booster away from the core stage.',
      'Cuatro pequeños motores sólidos en la punta. Unos dos minutos después del despegue, cuando los propulsores se apagan, se encienden para alejar el propulsor de la etapa central.'),
    facts: [fact('Per booster', 'Por propulsor', '4 forward, 4 aft', '4 delante, 4 atrás')],
  },
  {
    id: 'srb-fwd-skirt', group: 'boosters', finish: 'white', source: 'mixed',
    name: f('Booster forward skirt', 'Faldón delantero del propulsor'),
    text: f('Houses the booster’s avionics and its forward attachment to the core stage, through which it pushes the whole rocket up.',
      'Aloja la aviónica del propulsor y su unión delantera con la etapa central, por la que empuja todo el cohete hacia arriba.'),
  },
  {
    id: 'srb-fwd-segment', group: 'boosters', finish: 'white', source: 'rebuilt',
    name: f('Forward segment', 'Segmento delantero'),
    text: f('The top of the five motor segments. It holds the igniter that lights the propellant down the whole length of the booster.',
      'El más alto de los cinco segmentos del motor. Tiene el ignitor que enciende el propelente a lo largo de todo el propulsor.'),
  },
  {
    id: 'srb-center-segment', group: 'boosters', finish: 'white', source: 'rebuilt',
    name: f('Center segment', 'Segmento central'),
    text: f('A steel case filled with solid propellant (PBAN, a rubbery mix of aluminium powder and ammonium perchlorate). The cases are reused Space Shuttle hardware.',
      'Una carcasa de acero llena de propelente sólido (PBAN, una mezcla gomosa de polvo de aluminio y perclorato de amonio). Las carcasas son hardware reutilizado del transbordador espacial.'),
    facts: [fact('Per booster', 'Por propulsor', '3')],
  },
  {
    id: 'srb-aft-segment', group: 'boosters', finish: 'white', source: 'rebuilt',
    name: f('Aft segment', 'Segmento trasero'),
    text: f('The bottom motor segment, which carries the nozzle and the aft attachment ring.',
      'El segmento inferior del motor, que lleva la tobera y el anillo de unión trasero.'),
  },
  {
    id: 'srb-field-joints', group: 'boosters', finish: 'gray', source: 'rebuilt',
    name: f('Field joints', 'Juntas de campo'),
    text: f('Where the segments are pinned together at the launch site. Each joint is sealed with O-rings, redesigned after the Challenger accident.',
      'Donde los segmentos se unen con pasadores en el sitio de lanzamiento. Cada junta se sella con juntas tóricas, rediseñadas tras el accidente del Challenger.'),
    facts: [fact('Per booster', 'Por propulsor', '4')],
  },
  {
    id: 'srb-igniter', group: 'boosters', finish: 'metal', source: 'rebuilt',
    name: f('Booster igniter', 'Ignitor del propulsor'),
    text: f('A small rocket motor at the top of the forward segment. At liftoff the flight computers send the command, the booster’s ignition units send the pulse, and a pyrotechnic chain lights the igniter, whose flame runs down the bore and lights the propellant along the whole motor. Its metal structure and propellant, and the safe-and-arm device on top, are Space Shuttle inventory. Its size here is schematic.',
      'Un pequeño motor cohete en la parte alta del segmento delantero. Al despegar las computadoras de vuelo dan la orden, las unidades de encendido del propulsor envían el pulso y una cadena pirotécnica enciende el ignitor, cuya llama baja por el conducto central y enciende el propelente a lo largo de todo el motor. Su estructura metálica y su propelente, y el dispositivo de seguridad y armado de arriba, vienen del inventario del transbordador. Su tamaño aquí es esquemático.'),
    facts: [fact('Chain', 'Cadena', 'pyrotechnic device → initiator → igniter → motor', 'dispositivo pirotécnico → iniciador → ignitor → motor'), fact('Heritage', 'Herencia', 'Shuttle structure and propellant', 'estructura y propelente del transbordador'), fact('Change for SLS', 'Cambio para SLS', 'silica-filled rubber shear ply in its insulation', 'capa de caucho con sílice en su aislamiento')],
  },
  {
    id: 'srb-grain-star', group: 'boosters', finish: 'ablator', source: 'rebuilt',
    name: f('Forward star grain', 'Grano en estrella delantero'),
    text: f('The propellant in the forward segment is cast with a star-shaped bore: twelve fins (the Shuttle had eleven), made longer for SLS. The fins give a large burning surface at liftoff; as they burn away the surface shrinks and the thrust tails off. The fins’ size here is schematic.',
      'El propelente del segmento delantero se cuela con un conducto en forma de estrella: doce aletas (el transbordador tenía once), más largas para el SLS. Las aletas dan mucha superficie encendida al despegar; al consumirse la superficie se reduce y el empuje baja. El tamaño de las aletas aquí es esquemático.'),
    facts: [fact('Fins', 'Aletas', '12 (Shuttle: 11)', '12 (transbordador: 11)'), fact('Propellant', 'Propelente', 'PBAN composite', 'compuesto PBAN')],
  },
  {
    id: 'srb-grain', group: 'boosters', finish: 'ablator', source: 'rebuilt',
    name: f('Propellant grain', 'Grano de propelente'),
    text: f('The solid propellant cast inside the aft and centre segments, around a hollow bore that burns from the inside out. It is a rubbery composite: PBAN binder with an epoxy curing agent, ammonium perchlorate as oxidiser, aluminium powder as fuel and iron oxide to tune the burn rate, which was slowed for the five-segment motor. Each booster burns about six tons of it every second. The bore’s size here is schematic.',
      'El propelente sólido colado dentro de los segmentos trasero y centrales, alrededor de un conducto hueco que arde de adentro hacia afuera. Es un compuesto gomoso: aglutinante PBAN con un agente de curado epóxico, perclorato de amonio como oxidante, polvo de aluminio como combustible y óxido de hierro para ajustar la velocidad de combustión, que se redujo para el motor de cinco segmentos. Cada propulsor quema unas seis toneladas por segundo. El tamaño del conducto aquí es esquemático.'),
    facts: [fact('Burns', 'Consume', 'about 6 tons per second', 'unas 6 toneladas por segundo'), fact('Oxidiser', 'Oxidante', 'ammonium perchlorate', 'perclorato de amonio'), fact('Versus Shuttle', 'Frente al transbordador', '25 % more propellant', '25 % más propelente')],
  },
  {
    id: 'srb-inhibitors', group: 'boosters', finish: 'gray', source: 'rebuilt',
    name: f('Segment inhibitors', 'Inhibidores de los segmentos'),
    text: f('Rubber layers on the end faces of the centre segments’ propellant, which keep those faces from burning so the grain burns as designed. The aft faces are nearly fully covered by castable inhibitors, taller than on the Shuttle; the forward faces carry PBI-NBR rubber. Thickness here is schematic.',
      'Capas de caucho en las caras extremas del propelente de los segmentos centrales, que evitan que esas caras ardan para que el grano se queme como fue diseñado. Las caras traseras van casi del todo cubiertas por inhibidores colables, más altos que en el transbordador; las delanteras llevan caucho PBI-NBR. El espesor aquí es esquemático.'),
    facts: [fact('Forward faces', 'Caras delanteras', 'PBI-NBR rubber', 'caucho PBI-NBR'), fact('Aft faces', 'Caras traseras', 'castable inhibitor, nearly full', 'inhibidor colable, casi completo')],
  },
  {
    id: 'srb-insulation', group: 'boosters', finish: 'dark', source: 'rebuilt',
    name: f('Case insulation', 'Aislamiento de la carcasa'),
    text: f('A rubber lining bonded inside the steel case, between the case and the propellant, that keeps the combustion gases from the steel. The Shuttle used asbestos-filled rubber; SLS uses asbestos-free PBI-NBR. Gas released by the new rubber left voids in an early test segment, fixed by baking out the insulation longer and changing how it is laid up. Thickness here is schematic.',
      'Un revestimiento de caucho pegado dentro de la carcasa de acero, entre la carcasa y el propelente, que protege el acero de los gases de combustión. El transbordador usaba caucho con asbesto; el SLS usa PBI-NBR sin asbesto. El gas que soltaba el caucho nuevo dejó huecos en un segmento de prueba temprano, y se corrigió curando más tiempo el aislamiento y cambiando cómo se coloca. El espesor aquí es esquemático.'),
    facts: [fact('Material', 'Material', 'PBI-NBR (Shuttle: asbestos-silica NBR)', 'PBI-NBR (transbordador: NBR con asbesto y sílice)')],
  },
  {
    id: 'srb-aft-skirt', group: 'boosters', finish: 'white', source: 'mixed',
    name: f('Aft skirt', 'Faldón trasero'),
    text: f('The flared base of the booster. Before launch the whole rocket stands on the four hold-down posts of each aft skirt.',
      'La base acampanada del propulsor. Antes del despegue todo el cohete se apoya sobre los cuatro postes de anclaje de cada faldón trasero.'),
    facts: [fact('Hold-down posts', 'Postes de anclaje', '4')],
  },
  {
    id: 'srb-nozzle', group: 'boosters', finish: 'dark', source: 'rebuilt',
    name: f('Booster nozzle exit cone', 'Cono de salida de la tobera'),
    text: f('The flared end of each booster’s nozzle, where the gas expands and speeds up. Each booster gives about 3.6 million lbf of thrust for roughly two minutes; together the two give more than three quarters of the thrust at liftoff. The whole nozzle swivels on its flex bearing to steer. The SLS nozzle is larger than the Shuttle’s, with an expansion ratio of 7.2 against 7.72; its plies were re-angled so they would not lift.',
      'El extremo acampanado de la tobera de cada propulsor, donde el gas se expande y se acelera. Cada propulsor da unos 16 MN de empuje durante unos dos minutos; juntos aportan más de tres cuartos del empuje al despegar. Toda la tobera pivota sobre su cojinete flexible para dirigir. La tobera del SLS es más grande que la del transbordador, con una relación de expansión de 7,2 frente a 7,72; sus capas se reorientaron para que no se despeguen.'),
    facts: [fact('Thrust per booster', 'Empuje por propulsor', 'about 3.6 million lbf (16 MN)', 'unos 16 MN (3,6 millones de lbf)'), fact('Expansion ratio', 'Relación de expansión', '7.2 (Shuttle: 7.72)', '7,2 (transbordador: 7,72)'), fact('Burn', 'Encendido', 'about 2 minutes', 'unos 2 minutos'), fact('Built by', 'Fabricante', 'Northrop Grumman')],
  },
  {
    id: 'srb-nozzle-throat', group: 'boosters', finish: 'dark', source: 'rebuilt',
    name: f('Nozzle throat and nose', 'Garganta y nariz de la tobera'),
    text: f('The narrowest point of the nozzle and the nose above it, which reaches up into the motor case so the nozzle is partly buried in the propellant’s gas. For SLS the throat was made wider, with the exit and the length, to pass the larger motor’s gas. The nose ring’s plies were re-angled after a test showed unusual erosion. Contour here schematic; the throat follows the 7.2 expansion ratio.',
      'El punto más estrecho de la tobera y la nariz que tiene encima, que entra en la carcasa del motor de modo que la tobera queda en parte metida en el gas del propelente. Para el SLS se agrandó la garganta, junto con la salida y el largo, para dejar pasar el gas del motor más grande. Las capas del anillo de la nariz se reorientaron después de que una prueba mostró una erosión anormal. El contorno aquí es esquemático; la garganta sigue la relación de expansión de 7,2.'),
  },
  {
    id: 'srb-flex-bearing', group: 'boosters', finish: 'gray', source: 'rebuilt',
    name: f('Flex bearing', 'Cojinete flexible'),
    text: f('The joint the nozzle swivels on: rings of rubber and steel bonded in layers, which shear to let the nozzle tilt without any sliding part. A rubber boot, now PBI-NBR instead of the Shuttle’s asbestos rubber, shields it from the hot gas. For SLS the bearing is attached to the nose inlet housing. Size here schematic.',
      'La unión sobre la que pivota la tobera: anillos de caucho y acero pegados en capas, que se deforman para dejar inclinar la tobera sin ninguna pieza que deslice. Una funda de caucho, ahora PBI-NBR en vez del caucho con asbesto del transbordador, lo protege del gas caliente. En el SLS el cojinete se ancla a la carcasa de entrada de la nariz. Tamaño aquí esquemático.'),
    facts: [fact('Boot', 'Funda', 'PBI-NBR rubber', 'caucho PBI-NBR')],
  },
  {
    id: 'srb-nozzle-cowl', group: 'boosters', finish: 'gray', source: 'rebuilt',
    name: f('Nozzle cowl', 'Capota de la tobera'),
    text: f('A ring around the nozzle below the flex bearing that guards it from the heat at the base. SLS changed it to a triple wrap of glass-cloth and carbon-cloth phenolic, because the Shuttle’s silica-cloth material varied too much. Shape here schematic.',
      'Un anillo alrededor de la tobera debajo del cojinete flexible que lo protege del calor de la base. El SLS lo cambió por una triple envoltura de fenólico de tela de vidrio y de tela de carbono, porque el material de tela de sílice del transbordador variaba demasiado. Forma aquí esquemática.'),
    facts: [fact('Layers', 'Capas', 'glass-cloth, carbon-cloth, carbon-cloth phenolic', 'fenólico de tela de vidrio, de carbono y de carbono')],
  },
  {
    id: 'srb-aft-dome', group: 'boosters', finish: 'gray', source: 'rebuilt',
    name: f('Motor aft dome', 'Domo trasero del motor'),
    text: f('The steel dome that closes the bottom of the motor case, inside the aft skirt; the nozzle is fitted through its opening. Like the rest of the case it is reused Space Shuttle hardware. Its shape here is schematic.',
      'El domo de acero que cierra el fondo de la carcasa del motor, dentro del faldón trasero; la tobera se monta por su abertura. Como el resto de la carcasa, es hardware reutilizado del transbordador. Su forma aquí es esquemática.'),
  },
  {
    id: 'srb-hpu', group: 'boosters', finish: 'silver', source: 'rebuilt',
    name: f('Hydraulic power units', 'Unidades de potencia hidráulica'),
    text: f('They drive the nozzle actuators. An auxiliary power unit burns hydrazine to spin a hydraulic pump, and the pressure moves the actuators. The booster’s steering system is Space Shuttle hardware, now commanded by new SLS avionics; on the Shuttle each aft skirt carried two independent units between the actuators. Place and size here schematic.',
      'Mueven los actuadores de la tobera. Una unidad de potencia auxiliar quema hidracina para hacer girar una bomba hidráulica, y la presión mueve los actuadores. El sistema de dirección del propulsor es hardware del transbordador, ahora controlado por aviónica nueva del SLS; en el transbordador cada faldón trasero llevaba dos unidades independientes entre los actuadores. Ubicación y tamaño aquí esquemáticos.'),
    facts: [fact('Fuel', 'Combustible', 'hydrazine', 'hidracina'), fact('Per booster here', 'Por propulsor aquí', '2, as on the Shuttle', '2, como en el transbordador')],

  },
  {
    id: 'srb-tvc', group: 'boosters', finish: 'metal', source: 'rebuilt',
    name: f('Thrust vector actuators', 'Actuadores de vectorización'),
    text: f('Two hydraulic actuators per nozzle, one to rock it and one to tilt it, steering the rocket.',
      'Dos actuadores hidráulicos por tobera, uno para balancearla y otro para inclinarla, que dirigen el cohete.'),
    facts: [fact('Per nozzle', 'Por tobera', '2')],
  },
  {
    id: 'srb-aft-bsm', group: 'boosters', finish: 'gray', source: 'nasa',
    name: f('Aft separation motors', 'Motores de separación traseros'),
    text: f('Their partners at the bottom of the booster, firing at the same moment so the booster moves away cleanly.',
      'Sus compañeros en la base del propulsor, que se encienden al mismo tiempo para que el propulsor se aleje limpio.'),
  },
  {
    id: 'srb-systems-tunnel', group: 'boosters', finish: 'white', source: 'nasa',
    name: f('Booster systems tunnel', 'Túnel de sistemas del propulsor'),
    text: f('The cover along the outside of the booster for the cables between its forward and aft skirts.',
      'La cubierta a lo largo del propulsor para los cables entre sus faldones delantero y trasero.'),
  },
  {
    id: 'srb-aft-attach', group: 'boosters', finish: 'gray', source: 'nasa',
    name: f('Aft attach struts', 'Puntales de unión trasera'),
    text: f('Three struts tie the bottom of each booster to the core stage’s engine section: two parallel ones and a diagonal between them. They hold the bottom of the booster in place; its thrust goes into the core at the forward attachment. Each has a frangible bolt inside, cut at separation. The diagonal sits close to the core, so the aft separation motors are aimed to keep it clear.',
      'Tres puntales amarran la base de cada propulsor a la sección de motores de la etapa central: dos paralelos y uno diagonal entre ellos. Sujetan la base del propulsor; su empuje entra en la etapa por la unión delantera. Cada uno lleva dentro un perno frangible que se corta en la separación. El diagonal queda cerca de la etapa, así que los motores de separación traseros se orientan para mantenerlo alejado.'),
    facts: [fact('Struts', 'Puntales', '3 per booster', '3 por propulsor')],
  },
  {
    id: 'srb-aft-ring', group: 'boosters', finish: 'gray', source: 'nasa',
    name: f('Aft attach ring', 'Anillo de unión trasero'),
    text: f('The ring around the aft motor segment that the three struts are fixed to. On the Shuttle the external tank’s attach ring sat higher up; for SLS it was moved aft, swapping places with a stiffener ring on the segment, to meet the core stage.',
      'El anillo alrededor del segmento trasero del motor donde se fijan los tres puntales. En el transbordador el anillo de unión al tanque externo iba más arriba; para el SLS se bajó, intercambiando su lugar con un anillo rigidizador del segmento, para coincidir con la etapa central.'),
  },
  {
    id: 'srb-fwd-attach', group: 'core', finish: 'metal', source: 'nasa',
    name: f('Forward attach fittings', 'Herrajes de unión delantera'),
    text: f('Where each booster meets the core stage, at the ends of the intertank thrust beam: a ball-and-socket joint. The boosters’ forward attach points push up on the core’s fittings, so at liftoff the boosters lift the whole core stage through here.',
      'Donde cada propulsor se une a la etapa central, en los extremos de la viga de empuje del intertanque: una articulación de rótula. Los puntos de unión delanteros de los propulsores empujan hacia arriba los herrajes de la etapa, así que al despegar los propulsores levantan toda la etapa central por aquí.'),
    facts: [fact('Joint', 'Articulación', 'ball and socket', 'rótula')],
  },
  {
    id: 'srb-sep-bolts', group: 'boosters', finish: 'metal', source: 'rebuilt',
    name: f('Frangible separation bolts', 'Pernos frangibles de separación'),
    text: f('Each booster hangs on four frangible bolts: one in the forward ball joint and one inside each of the three aft struts. About two minutes into flight all eight are cut, and sixteen separation motors push the spent boosters away. Bolts placed and sized schematically.',
      'Cada propulsor cuelga de cuatro pernos frangibles: uno en la rótula delantera y uno dentro de cada uno de los tres puntales traseros. A unos dos minutos de vuelo se cortan los ocho, y dieciséis motores de separación alejan los propulsores agotados. Ubicación y tamaño de los pernos esquemáticos.'),
    facts: [fact('Per booster', 'Por propulsor', '4 (1 forward, 3 aft)', '4 (1 delante, 3 atrás)'), fact('Separation motors', 'Motores de separación', '16 in all', '16 en total')],
  },
];

export const PART_BY_ID = new Map(PARTS.map((p) => [p.id, p]));
