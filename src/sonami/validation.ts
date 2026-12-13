// Arrival times of the model (CPU reference run of the same equations) against observed first arrivals. Observations: NOAA NCEI
// tsunami runup database (tide gauges); 2004 also Merrifield et al. (2005), Geophys. Res. Lett. 32, L09603.
const VALIDATION: { event: string; site: { en: string; es: string }; model: string; observed: string }[] = [
  { event: 'Valdivia 1960', site: { en: 'Hilo, Hawaii', es: 'Hilo, Hawái' }, model: '14 h 20 min', observed: '14 h 47 min' },
  { event: 'Valdivia 1960', site: { en: 'Sanriku coast, Japan (Kamaishi gauge)', es: 'Costa de Sanriku, Japón (mareógrafo de Kamaishi)' }, model: '22 h 09 min', observed: '22 h 24 min' },
  { event: 'Tōhoku 2011', site: { en: 'Honolulu', es: 'Honolulu' }, model: '7 h 08 min', observed: '7 h 27 min' },
  { event: 'Tōhoku 2011', site: { en: 'Crescent City, California', es: 'Crescent City, California' }, model: '9 h 26 min', observed: '9 h 47 min' },
  { event: 'Tōhoku 2011', site: { en: 'Arica, Chile', es: 'Arica, Chile' }, model: '20 h 53 min', observed: '21 h 26 min' },
  { event: 'Tōhoku 2011', site: { en: 'Talcahuano, Chile', es: 'Talcahuano, Chile' }, model: '22 h 00 min', observed: '22 h 57 min' },
  { event: 'Sumatra 2004', site: { en: 'Colombo, Sri Lanka', es: 'Colombo, Sri Lanka' }, model: '2 h 20 min', observed: '2 h 50 min' },
  { event: 'Sumatra 2004', site: { en: 'Chennai, India', es: 'Chennai, India' }, model: '1 h 52 min', observed: '2 h 35 min' },
  { event: 'Sumatra 2004', site: { en: 'Malé, Maldives', es: 'Malé, Maldivas' }, model: '3 h 00 min', observed: '3 h 15 min' },
];

export function renderValidation() {
  const heads = { en: ['Earthquake', 'Site', 'Model', 'Observed'], es: ['Terremoto', 'Lugar', 'Modelo', 'Observado'] };
  const notes = {
    en: 'The model arrives between 15 minutes and an hour early, for two known reasons: it reads the wave at its ocean cell, up to tens of kilometres offshore of the tide gauge (Talcahuano’s sits at the head of a long, shallow bay), where the water is deeper and the wave faster; and over thousands of kilometres real tsunamis travel 1–2 % slower than the shallow-water equations predict, because seawater is compressible and the seafloor yields under the wave (Watada et al., 2014).',
    es: 'El modelo llega entre 15 minutos y una hora antes, por dos razones conocidas: lee la ola en su celda oceánica, hasta decenas de kilómetros mar adentro del mareógrafo (el de Talcahuano está al fondo de una bahía larga y poco profunda), donde el agua es más profunda y la ola más rápida; y a lo largo de miles de kilómetros los tsunamis reales viajan 1–2 % más lento de lo que predicen las ecuaciones de aguas someras, porque el agua de mar es compresible y el fondo cede bajo la ola (Watada et al., 2014).',
  };
  for (const l of ['en', 'es'] as const) {
    const table = document.getElementById(`validation-${l}`);
    if (!table) continue;
    const head = `<thead><tr>${heads[l].map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>`;
    const rows = VALIDATION.map(v => `<tr><td>${v.event}</td><td>${v.site[l]}</td><td class="num">${v.model}</td><td class="num">${v.observed}</td></tr>`).join('');
    table.innerHTML = `${head}<tbody>${rows}</tbody>`;
    let note = table.nextElementSibling;
    if (!note?.classList.contains('validation-note')) {
      note = document.createElement('p');
      note.className = 'validation-note';
      table.after(note);
    }
    note.textContent = notes[l];
  }
}
