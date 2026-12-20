// Copies RumboT1's land outlines (Natural Earth 1:50m, public domain, simplified to ~0.08°) into src/lanzar/land.ts,
// where the launch game paints them into the Earth's texture. Run: node scripts/lanzar/build-land.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync(new URL('../../public/rumbo-t1/index.html', import.meta.url), 'utf8');
const grab = (name) => {
  const start = html.indexOf(`const ${name} = [`);
  if (start < 0) throw new Error(`${name} not found`);
  const end = html.indexOf('\n  ];', start);
  return html.slice(start + `const ${name} = `.length, end + 4);
};
// Each entry is a string of deltas in 0.05° (lon, lat), the first pair absolute. Names and comments are dropped.
const strings = (src) => [...src.matchAll(/'(-?\d[\d,-]*)'/g)].map((m) => m[1]);
const land = strings(grab('LAND_SRC'));
const holes = strings(grab('HOLES_SRC'));
const out = `// Land outlines for the launch game's Earth: Natural Earth 1:50m (public domain) as simplified for RumboT1.
// Each string is lon,lat pairs in 0.05° units, the first absolute and the rest as deltas. Built by
// scripts/lanzar/build-land.mjs; do not edit by hand.
export const LAND: string[] = ${JSON.stringify(land)};
export const LAKES: string[] = ${JSON.stringify(holes)};
`;
writeFileSync(new URL('../../src/lanzar/land.ts', import.meta.url), out);
console.log(`${land.length} land outlines, ${holes.length} lakes, ${(out.length / 1024).toFixed(0)} KB`);
