export type Lang = 'en' | 'es';

const en = {
  back: 'barp.me',
  about: 'How it works',
  close: 'Close',
  language: 'Español',

  kicker: 'A rare disease in a knowledge graph',
  question: 'What does the world know about one rare cancer?',

  intro:
    'PrimeKG is Harvard’s precision-medicine knowledge graph: 8,100,498 links between diseases, genes, drugs, proteins and pathways. Pick a disease and walk outward from it. The number of links the graph has for it is, roughly, how much of humanity’s attention it has had.',

  diseaseLabel: 'Disease',
  findLabel: 'Any of the 17,080 diseases in the graph',
  findHint: 'type two letters',
  found: 'Pick one of the {n} matches.',
  loading: 'Walking the graph…',
  nothing2: 'Nothing by that name.',
  offline: 'The graph is not answering. The five above still work.',
  stepLabel: 'The walk',
  next: 'Walk one step',
  restart: 'Start again',
  done: 'The walk ends here',

  statEdges: 'Links in the graph',
  statGenes: 'Genes',
  statProteins: 'Proteins at two hops',
  statDrugs: 'Drugs reached',
  statHits: 'Already used against cancer',

  // Steps
  s0Title: 'The disease',
  s0Body:
    '{disease}. One node among 129,375. Everything the world has written down about it, as a graph, is what comes next.',

  s1Title: 'What the graph knows directly',
  s1Body:
    '{edges} links. {genes} gene{genesP} associated with it, {phenos} phenotype{phenosP}, and its place in the family of diseases.',
  s1BodyAsps:
    'Seven links. Two genes: ASPSCR1 and TFE3 — the two halves of the fusion that causes it, the t(X;17) translocation. Two phenotypes. A parent, soft tissue sarcoma, and two children. That is all of it. Breast cancer has 1,084.',

  s2Title: 'The repurposing question',
  s2Body:
    'Is there a drug that already targets one of those genes? If there is, it exists, it has passed safety trials, and nobody has tried it here. For {disease}: {directDrugs}.',
  s2Empty: 'none',
  s2BodyAsps:
    'Is there a drug that already hits ASPSCR1 or TFE3? No. Not one, out of 7,957 drugs in the graph. The short path is a dead end — and this is exactly where a rare disease stops being a search problem and starts being a dead end.',

  s3Title: 'One hop further',
  s3Body:
    'A gene does not work alone. {genes} gene{genesP} touch{genesV} {partners} other proteins — measured interactions, not guesses. Borrowing a neighbour’s biology is the only way around the hole.',

  s4Title: 'Drugs at two hops',
  s4Body:
    '{hop2Proteins} of those proteins have a drug pointed at them: {hop2Drugs} drugs in total. The graph has turned nothing into a list.',

  s5Title: 'Now sift',
  s5Body:
    'Most of that list is noise: glucose, copper, ammonia, lactose — molecules that bind everything. {hits} of the {hop2Drugs} are already used against cancer. Those are the only ones worth a human reading.',
  s5BodyAsps:
    'Most of that list is noise: aluminium, glucose, ammonia, lactose — molecules that bind everything. Two of the 57 are already used against cancer. One is worth reading twice: Tazemetostat, an EZH2 inhibitor approved for epithelioid sarcoma, sitting two hops from ASPS. And VCP is on the list — the protein the project’s own whitepaper had argued for, which the graph found without being told.',

  s4BodyNone:
    'No drug points at any of them. The walk ends here — not because the biology is a dead end, but because this is where the graph stops knowing.',
  s5BodyNone:
    'There is nothing to sift. The graph runs out before it reaches a drug. That is the ordinary case for a rare disease, and it is the whole argument for making the graph bigger.',
  capped: 'Too connected to walk whole: this follows {shown} of its {total} genes.',

  // the explorer
  graphCrumb: 'Graph',
  theWalk: 'The walk',
  exploreAll: 'Walk the whole graph',
  searchLabel: 'Search 129,375 nodes',
  searchPlaceholder: 'a disease, a gene, a drug, a pathway…',
  tryThese: 'Try',
  namesAreEnglish: 'Names are PrimeKG’s own, in English.',
  linksHere: '{n} links',
  drawingOf: 'drawing {n} of {m}',
  viaRel: 'via {r}',
  opening: 'Opening…',
  overLimit: 'The graph has hit its free daily read allowance. It comes back at midnight UTC.',
  partial: 'Too many links to draw whole — every relation gets an equal share.',
  legendPheno: 'phenotype',
  legendPathway: 'pathway',
  legendAnatomy: 'anatomy',

  hitsTitle: 'Reached, and already used against cancer',
  noiseTitle: 'And the noise it came with',
  via: 'via',
  approvedFor: 'approved for',
  nothing: 'nothing in the graph',
  andMore: 'and {n} more',
  showing: 'showing {n} of {m}',

  legendDisease: 'disease',
  legendGene: 'gene',
  legendProtein: 'protein',
  legendDrug: 'drug',
  legendHit: 'cancer drug',

  caution:
    'This is a map of what has been written down, not medical advice. A path in a graph is a question for a laboratory, never an answer for a patient.',
};

const es: typeof en = {
  back: 'barp.me',
  about: 'Cómo funciona',
  close: 'Cerrar',
  language: 'English',

  kicker: 'Una enfermedad rara en un grafo de conocimiento',
  question: '¿Qué sabe el mundo sobre un cáncer raro?',

  intro:
    'PrimeKG es el grafo de conocimiento de medicina de precisión de Harvard: 8.100.498 vínculos entre enfermedades, genes, fármacos, proteínas y vías. Elige una enfermedad y camina hacia afuera desde ella. Cuántos vínculos tiene es, más o menos, cuánta atención le ha dado la humanidad.',

  diseaseLabel: 'Enfermedad',
  findLabel: 'Cualquiera de las 17.080 enfermedades del grafo',
  findHint: 'escribe dos letras',
  found: 'Elige una de las {n} coincidencias.',
  loading: 'Recorriendo el grafo…',
  nothing2: 'Nada con ese nombre.',
  offline: 'El grafo no responde. Las cinco de arriba siguen funcionando.',
  stepLabel: 'El recorrido',
  next: 'Avanzar un paso',
  restart: 'Empezar de nuevo',
  done: 'El recorrido termina aquí',

  statEdges: 'Vínculos en el grafo',
  statGenes: 'Genes',
  statProteins: 'Proteínas a dos saltos',
  statDrugs: 'Fármacos alcanzados',
  statHits: 'Ya usados contra el cáncer',

  s0Title: 'La enfermedad',
  s0Body:
    '{disease}. Un nodo entre 129.375. Todo lo que el mundo ha dejado escrito sobre ella, como grafo, es lo que viene.',

  s1Title: 'Lo que el grafo sabe directamente',
  s1Body:
    '{edges} vínculos. {genes} gen{genesP} asociado{genesA} a ella, {phenos} fenotipo{phenosP}, y su lugar en la familia de enfermedades.',
  s1BodyAsps:
    'Siete vínculos. Dos genes: ASPSCR1 y TFE3 — las dos mitades de la fusión que la causa, la translocación t(X;17). Dos fenotipos. Un padre, sarcoma de tejido blando, y dos hijos. Eso es todo. El cáncer de mama tiene 1.084.',

  s2Title: 'La pregunta del reposicionamiento',
  s2Body:
    '¿Hay algún fármaco que ya apunte a uno de esos genes? Si lo hay, existe, pasó ensayos de seguridad y nadie lo ha probado aquí. Para {disease}: {directDrugs}.',
  s2Empty: 'ninguno',
  s2BodyAsps:
    '¿Hay algún fármaco que ya toque ASPSCR1 o TFE3? No. Ni uno, entre los 7.957 fármacos del grafo. El camino corto no lleva a ninguna parte — y es justo ahí donde una enfermedad rara deja de ser un problema de búsqueda y pasa a ser un callejón sin salida.',

  s3Title: 'Un salto más',
  s3Body:
    'Un gen no trabaja solo. {genes} gen{genesP} toca{genesV} {partners} proteínas más — interacciones medidas, no suposiciones. Pedir prestada la biología del vecino es la única vuelta al hoyo.',

  s4Title: 'Fármacos a dos saltos',
  s4Body:
    '{hop2Proteins} de esas proteínas tienen un fármaco apuntándoles: {hop2Drugs} fármacos en total. El grafo convirtió la nada en una lista.',

  s5Title: 'Ahora hay que tamizar',
  s5Body:
    'Casi toda esa lista es ruido: glucosa, cobre, amoníaco, lactosa — moléculas que se pegan a todo. {hits} de los {hop2Drugs} ya se usan contra el cáncer. Son los únicos que vale la pena que lea una persona.',
  s5BodyAsps:
    'Casi toda esa lista es ruido: aluminio, glucosa, amoníaco, lactosa — moléculas que se pegan a todo. Dos de los 57 ya se usan contra el cáncer. Uno vale leerlo dos veces: Tazemetostat, un inhibidor de EZH2 aprobado para sarcoma epitelioide, a dos saltos del ASPS. Y en la lista aparece VCP — la proteína que el whitepaper del proyecto defendía, y que el grafo encontró sin que nadie se lo dijera.',

  s4BodyNone:
    'Ningún fármaco apunta a ninguna de ellas. El recorrido termina acá — no porque la biología sea un callejón sin salida, sino porque es donde el grafo deja de saber.',
  s5BodyNone:
    'No hay nada que filtrar. El grafo se acaba antes de llegar a un fármaco. Es el caso corriente de una enfermedad rara, y es todo el argumento para hacer el grafo más grande.',
  capped: 'Demasiado conectada para recorrerla entera: esto sigue {shown} de sus {total} genes.',

  // el explorador
  graphCrumb: 'Grafo',
  theWalk: 'El recorrido',
  exploreAll: 'Recorrer el grafo entero',
  searchLabel: 'Buscar en 129.375 nodos',
  searchPlaceholder: 'una enfermedad, un gen, un fármaco, una ruta…',
  tryThese: 'Prueba',
  namesAreEnglish: 'Los nombres son los de PrimeKG, en inglés: «breast», no «mama».',
  linksHere: '{n} vínculos',
  drawingOf: 'dibujando {n} de {m}',
  viaRel: 'por {r}',
  opening: 'Abriendo…',
  overLimit: 'El grafo llegó a su cuota diaria gratuita de lecturas. Vuelve a medianoche UTC.',
  partial: 'Demasiados vínculos para dibujarlos todos — cada relación recibe una parte igual.',
  legendPheno: 'fenotipo',
  legendPathway: 'ruta',
  legendAnatomy: 'anatomía',

  hitsTitle: 'Alcanzados, y ya usados contra el cáncer',
  noiseTitle: 'Y el ruido que vino con ellos',
  via: 'vía',
  approvedFor: 'aprobado para',
  nothing: 'nada en el grafo',
  andMore: 'y {n} más',
  showing: 'se ven {n} de {m}',

  legendDisease: 'enfermedad',
  legendGene: 'gen',
  legendProtein: 'proteína',
  legendDrug: 'fármaco',
  legendHit: 'oncológico',

  caution:
    'Esto es un mapa de lo que está escrito, no consejo médico. Un camino en un grafo es una pregunta para un laboratorio, nunca una respuesta para un paciente.',
};

export const dict = { en, es };
export type Key = keyof typeof en;

export function t(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let s: string = dict[lang][key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
