// Builds Sonami's ocean grid from NOAA ETOPO 2022 (60 arc-second surface elevation).
//
// 1. Download the subsampled elevation (every 5th row and column, latitudes -80..80, ~33 MB) over OPeNDAP:
//    curl -o etopo.dods "https://www.ngdc.noaa.gov/thredds/dodsC/global/ETOPO2022/60s/60s_surface_elev_netcdf/ETOPO_2022_v1_60s_N90W180_surface.nc.dods?z.z%5B600:5:10199%5D%5B0:5:21599%5D"
// 2. node scripts/sonami/build-bathymetry.mjs etopo.dods public/sonami/ocean-depth-0p25.u16.gz
//
// Output: 1440 x 640 cells of 0.25°, row 0 at latitude -80, column 0 at longitude -180, cell-centred.
// Each cell is the mean water depth in metres (unsigned 16-bit, little endian); 0 is land.
// Surface elevation keeps ice shelves as land. Inland seas below sea level (Caspian, Dead Sea) and other
// small basins that are not connected to the world ocean are turned into land.
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: build-bathymetry.mjs <input.dods> <output.u16.gz>');

const SRC_ROWS = 1920, SRC_COLS = 4320; // 60" grid sampled every 5th cell
const FACTOR = 3; // 3 x 3 samples (15 arc-minutes) per output cell
const ROWS = SRC_ROWS / FACTOR, COLS = SRC_COLS / FACTOR;

const bytes = await readFile(input);
const marker = bytes.indexOf('\nData:\n');
if (marker < 0) throw new Error('Not an OPeNDAP .dods response.');
const view = new DataView(bytes.buffer, bytes.byteOffset + marker + 7);
const count = view.getInt32(0, false);
if (count !== SRC_ROWS * SRC_COLS) throw new Error(`Unexpected sample count ${count}.`);
const sample = index => view.getFloat32(8 + index * 4, false); // XDR: big-endian, after two length words

const depth = new Float32Array(ROWS * COLS);
const wet = new Uint8Array(ROWS * COLS);
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    let sum = 0, water = 0;
    for (let dy = 0; dy < FACTOR; dy++) for (let dx = 0; dx < FACTOR; dx++) {
      const z = sample((row * FACTOR + dy) * SRC_COLS + col * FACTOR + dx);
      if (z < 0) { water++; sum -= z; }
    }
    const cell = row * COLS + col;
    // Wet when most of the cell is sea; its depth is the mean over the whole cell, land counting as zero.
    if (water * 2 > FACTOR * FACTOR) { wet[cell] = 1; depth[cell] = sum / (FACTOR * FACTOR); }
  }
}

// Straits narrower than a cell close at this resolution. These stay open so their seas join the ocean;
// depths are the order of the real sills.
const straits = [
  { name: 'Gibraltar', lat: 35.95, lon: -5.6, depth: 300, span: [[0, -1], [0, 0], [0, 1]] },
  { name: 'Bab-el-Mandeb', lat: 12.6, lon: 43.35, depth: 150, span: [[0, 0], [-1, 0], [1, 0]] },
];
const cellOf = (lat, lon) => Math.floor((lat + 80) / 0.25) * COLS + Math.floor((lon + 180) / 0.25);
for (const strait of straits) {
  const base = cellOf(strait.lat, strait.lon);
  for (const [dr, dc] of strait.span) {
    const cell = base + dr * COLS + dc;
    if (!wet[cell]) { wet[cell] = 1; depth[cell] = strait.depth; }
  }
}

// Keep only water connected to the open Pacific (4-neighbour, wrapping in longitude).
const seed = cellOf(0, -150);
if (!wet[seed]) throw new Error('Seed cell in the Pacific is dry.');
const reached = new Uint8Array(ROWS * COLS);
const stack = [seed];
reached[seed] = 1;
while (stack.length) {
  const cell = stack.pop();
  const row = Math.floor(cell / COLS), col = cell % COLS;
  const next = [row * COLS + (col + 1) % COLS, row * COLS + (col + COLS - 1) % COLS];
  if (row > 0) next.push(cell - COLS);
  if (row < ROWS - 1) next.push(cell + COLS);
  for (const other of next) if (wet[other] && !reached[other]) { reached[other] = 1; stack.push(other); }
}

const result = new Uint16Array(ROWS * COLS);
let ocean = 0, removed = 0;
for (let cell = 0; cell < result.length; cell++) {
  if (wet[cell] && reached[cell]) { result[cell] = Math.min(65535, Math.max(1, Math.round(depth[cell]))); ocean++; }
  else if (wet[cell]) removed++;
}
for (const strait of straits) console.log(`${strait.name}: ${reached[cellOf(strait.lat, strait.lon)] ? 'open' : 'closed'}`);
console.log(`Mediterranean (Crete): ${reached[cellOf(35.5, 25)] ? 'connected' : 'isolated'}; Red Sea: ${reached[cellOf(20, 38.5)] ? 'connected' : 'isolated'}; Caspian: ${reached[cellOf(42, 51)] ? 'connected' : 'removed'}`);
console.log(`${ocean} ocean cells, ${removed} isolated water cells turned to land, max depth ${result.reduce((a, b) => Math.max(a, b), 0)} m`);

const raw = Buffer.from(result.buffer); // little endian on every platform Node runs on here
await writeFile(output, gzipSync(raw, { level: 9 }));
console.log(`Wrote ${output} (${ROWS} x ${COLS}).`);
