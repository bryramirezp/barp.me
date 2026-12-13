// Fetches observed tsunami travel times for Sonami's historical events from the NOAA NCEI Global Historical
// Tsunami Database (doi:10.7289/V5PN93H7), and writes scripts/sonami/ncei-observations.json.
//
//   node scripts/sonami/fetch-ncei.mjs
//
// Kept: instrumental records (tide gauges, and deep-ocean gauges where NCEI lists them) with a first-arrival travel
// time, not flagged doubtful. Eyewitness and survey records are left out: their times are not measured.
import { writeFileSync } from 'node:fs';

const API = 'https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/tsunamis/runups';
// Sonami event id → NCEI tsunami event id.
const EVENTS = {
  'valdivia-1960': 1902, 'alaska-1964': 1954, 'arequipa-2001': 2373, 'sumatra-2004': 2439,
  'maule-2010': 4682, 'tohoku-2011': 5413, 'iquique-2014': 5557, 'illapel-2015': 5590,
};
const OUT = new URL('./ncei-observations.json', import.meta.url);

async function runups(eventId) {
  const items = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`${API}?tsunamiEventId=${eventId}&itemsPerPage=200&page=${page}`);
    if (!response.ok) throw new Error(`NCEI ${eventId} page ${page}: ${response.status}`);
    const body = await response.json();
    items.push(...(body.items ?? []));
    if (page >= (body.totalPages ?? 1)) return items;
  }
}

const measured = new Map();
const out = {};
for (const [id, nceiId] of Object.entries(EVENTS)) {
  const all = await runups(nceiId);
  for (const r of all) measured.set(r.typeMeasurementId, (measured.get(r.typeMeasurementId) ?? 0) + 1);
  const gauges = all
    .filter(r => (r.typeMeasurementId === 2 || r.typeMeasurementId === 3) && r.doubtful !== 'y')
    .filter(r => r.travHours != null || r.travMins != null)
    .filter(r => Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map(r => ({
      ncei: r.id, place: r.locationName, country: r.country, lat: r.latitude, lon: r.longitude,
      kind: r.typeMeasurementId === 3 ? 'deep-ocean' : 'tide-gauge',
      travelMin: (r.travHours ?? 0) * 60 + (r.travMins ?? 0),
      heightM: r.runupHt ?? null,
    }))
    .filter(r => r.travelMin > 0);
  out[id] = { nceiEventId: nceiId, records: all.length, gauges };
  console.log(`${id} (NCEI ${nceiId}): ${all.length} records, ${gauges.length} instrumental travel times`);
}
console.log('measurement types seen (NCEI typeMeasurementId → count):', Object.fromEntries(measured));
writeFileSync(OUT, JSON.stringify({ source: 'NOAA NCEI Global Historical Tsunami Database, doi:10.7289/V5PN93H7', fetched: new Date().toISOString().slice(0, 10), events: out }, null, 1));
