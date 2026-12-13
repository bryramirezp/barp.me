// Sonami's ocean grid: 1440 x 640 cells of 0.25°, cell-centred, latitudes -80..80, longitude wrapping.
// Row 0 is the southernmost row, column 0 starts at longitude -180. Depth in metres, 0 is land.

export const COLS = 1440;
export const ROWS = 640;
export const CELL_DEG = 0.25;
export const LAT_SOUTH = -80;
export const LAT_NORTH = LAT_SOUTH + ROWS * CELL_DEG;

export const EARTH_RADIUS = 6_371_000; // m
export const GRAVITY = 9.81; // m/s²
export const EARTH_ROTATION = 7.2921159e-5; // rad/s
export const MIN_DEPTH = 10; // m: the shallowest water the model keeps, so coastal cells never stall the wave

const RAD = Math.PI / 180;
export const CELL_RAD = CELL_DEG * RAD;

export const latOfRow = (row: number) => LAT_SOUTH + (row + 0.5) * CELL_DEG;
export const lonOfCol = (col: number) => -180 + (col + 0.5) * CELL_DEG;
export const rowOf = (lat: number) => Math.floor((lat - LAT_SOUTH) / CELL_DEG);
export const colOf = (lon: number) => ((Math.floor((lon + 180) / CELL_DEG) % COLS) + COLS) % COLS;

/** Decodes the shipped grid (unsigned 16-bit little-endian metres, optionally gzip-compressed bytes already inflated). */
export function decodeDepth(bytes: Uint8Array): Float32Array {
  if (bytes.byteLength !== COLS * ROWS * 2) throw new Error(`Ocean grid has ${bytes.byteLength} bytes, expected ${COLS * ROWS * 2}.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const depth = new Float32Array(COLS * ROWS);
  for (let cell = 0; cell < depth.length; cell++) {
    const metres = view.getUint16(cell * 2, true);
    depth[cell] = metres > 0 ? Math.max(MIN_DEPTH, metres) : 0;
  }
  return depth;
}

/**
 * Largest stable time step of the staggered leapfrog scheme (CFL condition of the 2-D linear long-wave equations):
 * dt ≤ 1 / (c · √(1/dx² + 1/dy²)), with c = √(g·h), taken over every wet cell, times a safety factor.
 */
export function stableTimeStep(depth: Float32Array, safety = 0.8): number {
  const dy = EARTH_RADIUS * CELL_RAD;
  let limit = Infinity;
  for (let row = 0; row < ROWS; row++) {
    const dx = EARTH_RADIUS * Math.cos(latOfRow(row) * RAD) * CELL_RAD;
    let deepest = 0;
    for (let col = 0; col < COLS; col++) deepest = Math.max(deepest, depth[row * COLS + col]);
    if (!deepest) continue;
    const c = Math.sqrt(GRAVITY * deepest);
    limit = Math.min(limit, 1 / (c * Math.sqrt(1 / (dx * dx) + 1 / (dy * dy))));
  }
  return safety * limit;
}

/** Great-circle distance in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return (2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)))) / 1000;
}

/** The wet cell nearest to a point, within maxKm; -1 when there is none (inland, or beyond the grid). */
export function nearestWetCell(depth: Float32Array, lat: number, lon: number, maxKm = 80): number {
  if (lat < LAT_SOUTH - 1 || lat > LAT_NORTH + 1) return -1;
  const row0 = Math.min(ROWS - 1, Math.max(0, rowOf(lat))), col0 = colOf(lon);
  const reach = Math.ceil(maxKm / 111 / CELL_DEG / Math.max(0.2, Math.cos(lat * RAD))) + 1;
  let best = -1, bestKm = maxKm;
  for (let dr = -reach; dr <= reach; dr++) {
    const row = row0 + dr;
    if (row < 0 || row >= ROWS) continue;
    for (let dc = -reach; dc <= reach; dc++) {
      const col = (col0 + dc + COLS) % COLS, cell = row * COLS + col;
      if (!depth[cell]) continue;
      const km = distanceKm(lat, lon, latOfRow(row), lonOfCol(col));
      if (km <= bestKm) { bestKm = km; best = cell; }
    }
  }
  return best;
}
