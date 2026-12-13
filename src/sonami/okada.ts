// Seafloor uplift of an earthquake: Okada (1985), "Surface deformation due to shear and tensile faults in a
// half-space", Bull. Seismol. Soc. Am. 75(4), 1135–1154. Vertical surface displacement of a finite rectangular
// fault with uniform slip in a homogeneous elastic half-space, summed with Chinnery's notation over the four corners.
// The tsunami starts as a copy of that uplift on the sea surface (the usual instantaneous-source assumption).
import { COLS, ROWS, CELL_DEG, EARTH_RADIUS, latOfRow, lonOfCol, rowOf, colOf } from './grid.ts';

const RAD = Math.PI / 180;
const POISSON = 0.25;
const RIGIDITY = 4e10; // Pa, typical of subduction zones

export interface FaultSegment {
  lat: number; // centroid, degrees
  lon: number;
  strike: number; // degrees clockwise from north; the fault dips to the right of the strike direction
  dip: number; // degrees
  rake: number; // degrees; 90 is a pure thrust
  lengthKm: number; // along strike
  widthKm: number; // down dip
  slipM: number; // uniform slip
  topKm: number; // depth of the upper edge
}

/** Seismic moment (N·m) from moment magnitude (Hanks & Kanamori 1979, IASPEI form). */
export const momentFromMagnitude = (mw: number) => 10 ** (1.5 * mw + 9.1);
export const magnitudeFromMoment = (m0: number) => (Math.log10(m0) - 9.1) / 1.5;

/**
 * A single-plane subduction thrust for a magnitude, with rupture length and width from the scaling relations of
 * Blaser et al. (2010) for reverse faults in subduction zones, and the slip that releases the seismic moment
 * M0 = μ·L·W·D.
 */
export function thrustFromMagnitude(mw: number, lat: number, lon: number, strike: number, dip = 15, topKm = 5): FaultSegment {
  const lengthKm = 10 ** (-2.37 + 0.57 * mw);
  const widthKm = 10 ** (-1.86 + 0.46 * mw);
  const slipM = momentFromMagnitude(mw) / (RIGIDITY * lengthKm * 1e3 * widthKm * 1e3);
  return { lat, lon, strike, dip, rake: 90, lengthKm, widthKm, slipM, topKm };
}

export const segmentMoment = (s: FaultSegment) => RIGIDITY * s.lengthKm * 1e3 * s.widthKm * 1e3 * s.slipM;

/** Slip that gives a segment the share of a magnitude's moment proportional to its area. */
export function withMagnitude(segments: Omit<FaultSegment, 'slipM'>[], mw: number): FaultSegment[] {
  const area = segments.reduce((sum, s) => sum + s.lengthKm * s.widthKm * 1e6, 0);
  const slipM = momentFromMagnitude(mw) / (RIGIDITY * area);
  return segments.map(s => ({ ...s, slipM }));
}

// Okada's auxiliary terms for the vertical component (his equations 25–26 and the I4, I5 of 28–29).
function uzStrikeSlip(xi: number, eta: number, q: number, sd: number, cd: number): number {
  const R = Math.sqrt(xi * xi + eta * eta + q * q);
  const db = eta * sd - q * cd;
  const I4 = cd > 1e-6
    ? (1 - 2 * POISSON) / cd * (Math.log(R + db) - sd * Math.log(R + eta))
    : -(1 - 2 * POISSON) * q / (R + db);
  return db * q / (R * (R + eta)) + q * sd / (R + eta) + I4 * sd;
}

function uzDipSlip(xi: number, eta: number, q: number, sd: number, cd: number): number {
  const R = Math.sqrt(xi * xi + eta * eta + q * q);
  const db = eta * sd - q * cd;
  const X = Math.sqrt(xi * xi + q * q);
  let I5: number;
  if (cd > 1e-6) {
    I5 = xi === 0 ? 0 : (1 - 2 * POISSON) * 2 / cd
      * Math.atan((eta * (X + q * cd) + X * (R + X) * sd) / (xi * (R + X) * cd));
  } else {
    I5 = -(1 - 2 * POISSON) * xi * sd / (R + db);
  }
  return db * q / (R * (R + xi)) + sd * Math.atan(xi * eta / (q * R)) - I5 * sd * cd;
}

/** Vertical displacement (m) at a point `east`, `north` metres from the segment's centroid. */
export function okadaUplift(s: FaultSegment, east: number, north: number): number {
  const strike = s.strike * RAD, rake = s.rake * RAD;
  const sd = Math.sin(s.dip * RAD), cd = Math.cos(s.dip * RAD);
  const L = s.lengthKm * 1e3, W = s.widthKm * 1e3;
  // Okada's frame: x along strike from the fault's end, y perpendicular pointing up-dip, origin above the lower edge.
  const along = east * Math.sin(strike) + north * Math.cos(strike);
  const across = -east * Math.cos(strike) + north * Math.sin(strike);
  const x = along + L / 2;
  const y = across + (W / 2) * cd;
  const d = s.topKm * 1e3 + W * sd; // depth of the lower edge
  return okadaFrameUplift(x, y, d, s.dip, L, W, s.slipM * Math.cos(rake), s.slipM * Math.sin(rake));
}

/** Okada's own frame: point (x, y) on the surface, lower edge at depth d, strike-slip U1 and dip-slip U2. */
export function okadaFrameUplift(x: number, y: number, d: number, dipDeg: number, L: number, W: number, U1: number, U2: number): number {
  const sd = Math.sin(dipDeg * RAD), cd = Math.cos(dipDeg * RAD);
  const p = y * cd + d * sd;
  let q = y * sd - d * cd;
  if (Math.abs(q) < 1e-9 * (L + W)) q = 1e-9 * (L + W); // keeps atan(ξη / qR) defined on the plane's surface trace
  const chinnery = (f: (xi: number, eta: number, q: number, sd: number, cd: number) => number) =>
    f(x, p, q, sd, cd) - f(x, p - W, q, sd, cd) - f(x - L, p, q, sd, cd) + f(x - L, p - W, q, sd, cd);
  return -U1 / (2 * Math.PI) * chinnery(uzStrikeSlip) - U2 / (2 * Math.PI) * chinnery(uzDipSlip);
}

/**
 * Gaussian filter (σ = 1 cell) over wet cells. The water column already smooths the seafloor's movement
 * before it reaches the surface (Kajiura 1963); here the filter also removes features shorter than about four cells,
 * which the grid cannot carry and would otherwise leave as a trail of numerical ripples behind the wave.
 */
function smoothToGrid(eta: Float32Array, depth: Float32Array, sigma = 1): void {
  const radius = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * radius + 1 }, (_, k) => Math.exp(-((k - radius) ** 2) / (2 * sigma * sigma)));
  let row0 = ROWS, row1 = -1;
  for (let c = 0; c < eta.length; c++) if (eta[c] !== 0) { const r = Math.floor(c / COLS); row0 = Math.min(row0, r); row1 = Math.max(row1, r); }
  if (row1 < 0) return;
  row0 = Math.max(0, row0 - radius); row1 = Math.min(ROWS - 1, row1 + radius);
  const pass = (source: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(source.length);
    for (let row = row0; row <= row1; row++) for (let col = 0; col < COLS; col++) {
      const cell = row * COLS + col;
      if (!depth[cell]) continue;
      let sum = 0, weight = 0;
      for (let k = -radius; k <= radius; k++) {
        const r = horizontal ? row : row + k;
        if (r < 0 || r >= ROWS) continue;
        const other = r * COLS + (horizontal ? (col + k + COLS) % COLS : col);
        if (!depth[other]) continue;
        sum += kernel[k + radius] * source[other];
        weight += kernel[k + radius];
      }
      out[cell] = weight ? sum / weight : 0;
    }
    return out;
  };
  eta.set(pass(pass(eta, true), false));
}

/**
 * Initial sea-surface displacement on the grid: the summed uplift of every segment on wet cells,
 * evaluated within a margin of each rupture (beyond it the deformation is negligible).
 */
export function initialSurface(depth: Float32Array, segments: FaultSegment[]): Float32Array {
  const eta = new Float32Array(COLS * ROWS);
  for (const s of segments) {
    const marginKm = s.lengthKm / 2 + s.widthKm + 150;
    const dLat = marginKm / 111.2;
    const dLon = marginKm / (111.2 * Math.max(0.15, Math.cos(s.lat * RAD)));
    const row0 = Math.max(0, rowOf(s.lat - dLat)), row1 = Math.min(ROWS - 1, rowOf(s.lat + dLat));
    const span = Math.min(COLS / 2, Math.ceil(dLon / CELL_DEG));
    const centre = colOf(s.lon);
    const cosLat = Math.cos(s.lat * RAD);
    for (let row = row0; row <= row1; row++) {
      const north = (latOfRow(row) - s.lat) * RAD * EARTH_RADIUS;
      for (let k = -span; k <= span; k++) {
        const col = (centre + k + COLS) % COLS, cell = row * COLS + col;
        if (!depth[cell]) continue;
        let dLonDeg = lonOfCol(col) - s.lon;
        dLonDeg -= 360 * Math.round(dLonDeg / 360);
        const east = dLonDeg * RAD * EARTH_RADIUS * cosLat;
        eta[cell] += okadaUplift(s, east, north);
      }
    }
  }
  // The elastic solution has a long, centimetre-scale tail. Below 1 % of the peak it is dropped, so the source is
  // the rupture area and a distant coast's arrival is the wave's, not the far tail of the static deformation.
  // The cut is applied again after the smoothing, so the filter does not widen the source.
  let peak = 0;
  for (const v of eta) peak = Math.max(peak, Math.abs(v));
  const cutoff = Math.max(0.01, 0.01 * peak);
  const cut = () => { for (let cell = 0; cell < eta.length; cell++) if (Math.abs(eta[cell]) < cutoff) eta[cell] = 0; };
  cut();
  smoothToGrid(eta, depth);
  cut();
  return eta;
}
