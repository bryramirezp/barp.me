// Builds public/sonami/faults.json: the world's plate boundaries as fault lines Sonami can rupture.
//
//   node scripts/sonami/build-faults.mjs <PB2002_steps.json> <Slab2_TXT folder>
//
// Geometry and boundary type: PB2002 (Bird 2003, G-cubed 4(3), 1027), as GeoJSON from github.com/fraxen/tectonicplates
// (ODC-By 1.0). Each ~50-100 km "step" carries a class: SUB subduction, OCB/CCB convergent, OTF/CTF transform,
// OSR/CRB spreading ridge or rift. Steps are chained into polylines of one boundary and one kind.
// Subduction geometry: Slab2 (Hayes et al. 2018, Science 362, 58-61; USGS, doi:10.5066/F7PV6JNV), text grids of slab
// depth, strike and dip every 0.05°. At each trench vertex the megathrust's strike and mean dip are read from the
// slab nodes between 10 and 40 km deep within 150 km; where Slab2 has no model, the strike follows PB2002's
// subduction polarity and the dip is 15°.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [stepsPath, slabDir] = process.argv.slice(2);
if (!stepsPath || !slabDir) { console.error('usage: build-faults.mjs <PB2002_steps.json> <Slab2_TXT folder>'); process.exit(1); }
const OUT = new URL('../../public/sonami/faults.json', import.meta.url);
const RAD = Math.PI / 180;

const KIND = { SUB: 'subduction', OCB: 'convergent', CCB: 'convergent', OTF: 'transform', CTF: 'transform', OSR: 'ridge', CRB: 'ridge' };

const distanceKm = (lat1, lon1, lat2, lon2) => {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
};
const azimuth = (lat1, lon1, lat2, lon2) => {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
};
const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const circularMean = values => {
  let s = 0, c = 0;
  for (const v of values) { s += Math.sin(v * RAD); c += Math.cos(v * RAD); }
  return (Math.atan2(s, c) / RAD + 360) % 360;
};
const median = values => { const v = [...values].sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };

// ---------- Slab2: shallow nodes, bucketed by 1° ----------
const buckets = new Map();
const bucketKey = (lat, lon) => Math.floor(lat) * 1000 + Math.floor(((lon + 180) % 360 + 360) % 360);
let slabNodes = 0;
const files = readdirSync(slabDir);
for (const depFile of files.filter(f => f.includes('_dep_'))) {
  const region = depFile.slice(0, 3);
  const read = kind => readFileSync(join(slabDir, files.find(f => f.startsWith(`${region}_slab2_${kind}_`))), 'utf8').split('\n');
  const dep = read('dep'), str = read('str'), dip = read('dip');
  for (let i = 0; i < dep.length; i++) {
    const [x, y, z] = dep[i].split(',');
    if (!z || z.startsWith('NaN')) continue;
    const depthKm = -Number(z);
    if (depthKm > 60) continue;
    const [sx, sy, s] = str[i].split(','), [, , d] = dip[i].split(',');
    if (sx !== x || sy !== y) throw new Error(`${region}: grids out of step at line ${i}`);
    const lat = Number(y), lon = ((Number(x) + 180) % 360 + 360) % 360 - 180;
    const node = { lat, lon, depthKm, strike: Number(s), dip: Number(d) };
    if (!Number.isFinite(node.strike) || !Number.isFinite(node.dip)) continue;
    const key = bucketKey(lat, lon);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(node);
    slabNodes++;
  }
}
console.log(`Slab2: ${slabNodes} nodes shallower than 60 km`);

function slabNear(lat, lon, radiusKm) {
  const out = [], dLat = Math.ceil(radiusKm / 111) + 1, dLon = Math.ceil(radiusKm / (111 * Math.max(0.2, Math.cos(lat * RAD)))) + 1;
  for (let a = -dLat; a <= dLat; a++) for (let b = -dLon; b <= dLon; b++) {
    for (const n of buckets.get(bucketKey(lat + a, lon + b)) ?? []) {
      const km = distanceKm(lat, lon, n.lat, n.lon);
      if (km <= radiusKm) out.push({ ...n, km });
    }
  }
  return out;
}

/** Megathrust at a trench vertex from Slab2, or null where Slab2 has no model there. */
function megathrust(lat, lon) {
  const near = slabNear(lat, lon, 150);
  const seismogenic = near.filter(n => n.depthKm >= 10 && n.depthKm <= 40);
  if (seismogenic.length < 8) return null;
  const closest = near.filter(n => n.km <= 80);
  const top = closest.length ? Math.min(...closest.map(n => n.depthKm)) : 5;
  return {
    strike: Math.round(circularMean(seismogenic.map(n => n.strike))),
    dip: Math.round(median(seismogenic.map(n => n.dip)) * 10) / 10,
    top: Math.round(Math.min(12, Math.max(3, top)) * 10) / 10,
  };
}

// ---------- PB2002: chain steps into polylines ----------
const steps = JSON.parse(readFileSync(stepsPath, 'utf8')).features
  .map(f => ({ ...f.properties, coords: f.geometry.coordinates }))
  .sort((a, b) => a.SEQNUM - b.SEQNUM);
const lines = [];
for (const step of steps) {
  const kind = KIND[step.STEPCLASS];
  if (!kind) continue;
  if (Math.abs(step.STARTLAT) > 80 || Math.abs(step.FINALLAT) > 80) continue; // beyond the model's ocean (80°S-80°N)
  const previous = lines.at(-1);
  const start = [step.STARTLONG, step.STARTLAT], end = [step.FINALLONG, step.FINALLAT];
  const joins = previous && previous.kind === kind && previous.plates === step.PLATEBOUND &&
    Math.abs(previous.points.at(-1)[0] - start[0]) < 1e-3 && Math.abs(previous.points.at(-1)[1] - start[1]) < 1e-3;
  if (joins) { previous.points.push(end); previous.steps.push(step); }
  else lines.push({ kind, plates: step.PLATEBOUND, points: [start, end], steps: [step] });
}

// ---------- subduction: Slab2 where it exists, PB2002 polarity elsewhere ----------
// Which side of a PB2002 step the subducting plate lies on is learnt from the vertices Slab2 covers: the slab dips
// to the right of its strike, so a strike along the step's direction puts the overriding plate on the right.
const votes = { '\\': [0, 0], '/': [0, 0] };
for (const line of lines.filter(l => l.kind === 'subduction')) {
  const slash = line.plates.includes('\\') ? '\\' : '/';
  line.vertices = line.points.map(([lon, lat], k) => {
    const a = line.points[Math.max(0, k - 1)], b = line.points[Math.min(line.points.length - 1, k + 1)];
    const heading = azimuth(a[1], a[0], b[1], b[0]);
    const slab = megathrust(lat, lon);
    if (slab) votes[slash][angleGap(slab.strike, heading) < 90 ? 0 : 1]++;
    return { lon, lat, heading, slab };
  });
}
const alongFor = Object.fromEntries(Object.entries(votes).map(([slash, [along, against]]) => [slash, along >= against]));
console.log('Polarity from Slab2 (strike along / against the step direction):', votes);

let fromSlab = 0, fromPolarity = 0;
const faults = lines.map(line => {
  const fault = { kind: line.kind, plates: line.plates, points: line.points.map(([lon, lat]) => [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000]) };
  if (line.kind === 'subduction') {
    const along = alongFor[line.plates.includes('\\') ? '\\' : '/'];
    fault.megathrust = line.vertices.map(v => {
      if (v.slab) { fromSlab++; return [v.slab.strike, v.slab.dip, v.slab.top, 1]; }
      fromPolarity++;
      return [Math.round(along ? v.heading : (v.heading + 180) % 360), 15, 5, 0];
    });
  }
  if (line.kind === 'transform') {
    // PB2002's right-lateral rate: positive is dextral (rake 180), negative sinistral (rake 0).
    const dextral = line.steps.reduce((sum, s) => sum + s.VELOCITYRI * s.STEPLENGTH, 0);
    fault.dextral = dextral >= 0;
  }
  return fault;
});

// A trench that changes plate pair (Peru-Chile is AN\SA, NZ\SA, NZ\AP, NZ\SA, NZ\ND) is one fault to a rupture:
// subduction lines that meet end to end are joined, and `plates` keeps each part's pair from its first vertex.
for (const f of faults) f.plates = [[0, f.plates]];
const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3;
const reverse = f => {
  const n = f.points.length;
  f.points.reverse();
  f.megathrust.reverse();
  const parts = f.plates.map(([start, code], i) => [n - 1 - (i + 1 < f.plates.length ? f.plates[i + 1][0] - 1 : n - 1), code]);
  f.plates = parts.reverse();
};
const append = (a, b) => {
  const offset = a.points.length - 1;
  a.points.push(...b.points.slice(1));
  a.megathrust.push(...b.megathrust.slice(1));
  a.plates.push(...b.plates.map(([start, code]) => [start + offset, code]));
};
let trenches = faults.filter(f => f.kind === 'subduction');
for (let merged = true; merged;) {
  merged = false;
  outer: for (const a of trenches) for (const b of trenches) {
    if (a === b) continue;
    if (same(a.points.at(-1), b.points[0])) append(a, b);
    else if (same(a.points.at(-1), b.points.at(-1))) { reverse(b); append(a, b); }
    else continue;
    trenches = trenches.filter(f => f !== b);
    merged = true;
    break outer;
  }
}
faults.splice(0, faults.length, ...faults.filter(f => f.kind !== 'subduction'), ...trenches);

const counts = faults.reduce((c, f) => ({ ...c, [f.kind]: (c[f.kind] ?? 0) + 1 }), {});
console.log(`${faults.length} fault lines`, counts);
console.log(`trench vertices: ${fromSlab} from Slab2, ${fromPolarity} from PB2002 polarity`);
writeFileSync(OUT, JSON.stringify({
  sources: 'PB2002 (Bird 2003), Slab2 (Hayes et al. 2018)',
  // kind; plates as [first vertex, PB2002 pair] runs (for subduction "A\\B": A subducts, "A/B": B subducts);
  // [lon, lat] vertices; megathrust per vertex as [strike, dip, top depth km, 1 if from Slab2]; transform sense.
  faults,
}));
console.log(`wrote ${OUT.pathname} (${readFileSync(OUT).length} bytes)`);
