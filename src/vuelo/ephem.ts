// Low-precision analytic positions of the Moon and the Sun, geocentric, in the equatorial frame of date (the same
// frame as ECI here, since Earth-fixed points are rotated in with sidereal time). Series from Montenbruck & Gill,
// Satellite Orbits (2000), section 3.3.2, after Brown's lunar theory: about 10" in longitude and a few hundred km in
// distance for the Moon, 0.1° for the Sun. The precession term that refers them to J2000 is left out on purpose.

import { DEG } from './consts.ts';
import type { V3 } from './vec.ts';

const ARCSEC = DEG / 3600;
const EPS = 23.43929111 * DEG; // obliquity of the ecliptic

/** Julian centuries since J2000 for a Julian date. */
const centuries = (jd: number) => (jd - 2451545) / 36525;

const eclipticToEquatorial = (lon: number, lat: number, r: number): V3 => {
  const x = r * Math.cos(lat) * Math.cos(lon);
  const y = r * Math.cos(lat) * Math.sin(lon);
  const z = r * Math.sin(lat);
  return [x, Math.cos(EPS) * y - Math.sin(EPS) * z, Math.sin(EPS) * y + Math.cos(EPS) * z];
};

/** Geocentric Moon position, m. */
export function moonPosition(jd: number): V3 {
  const T = centuries(jd);
  const L0 = (218.31617 + 481267.88088 * T) * DEG;
  const l = (134.96292 + 477198.86753 * T) * DEG;
  const lp = (357.52543 + 35999.04944 * T) * DEG;
  const F = (93.27283 + 483202.01873 * T) * DEG;
  const D = (297.85027 + 445267.11135 * T) * DEG;
  const dL =
    22640 * Math.sin(l) + 769 * Math.sin(2 * l) - 4586 * Math.sin(l - 2 * D) + 2370 * Math.sin(2 * D) - 668 * Math.sin(lp)
    - 412 * Math.sin(2 * F) - 212 * Math.sin(2 * l - 2 * D) - 206 * Math.sin(l + lp - 2 * D) + 192 * Math.sin(l + 2 * D)
    - 165 * Math.sin(lp - 2 * D) + 148 * Math.sin(l - lp) - 125 * Math.sin(D) - 110 * Math.sin(l + lp) - 55 * Math.sin(2 * F - 2 * D);
  const lon = L0 + dL * ARCSEC;
  const S = F + (dL + 412 * Math.sin(2 * F) + 541 * Math.sin(lp)) * ARCSEC;
  const h = F - 2 * D;
  const N = -526 * Math.sin(h) + 44 * Math.sin(l + h) - 31 * Math.sin(-l + h) - 23 * Math.sin(lp + h) + 11 * Math.sin(-lp + h)
    - 25 * Math.sin(-2 * l + F) + 21 * Math.sin(-l + F);
  const lat = (18520 * Math.sin(S) + N) * ARCSEC;
  const r = (385000 - 20905 * Math.cos(l) - 3699 * Math.cos(2 * D - l) - 2956 * Math.cos(2 * D) - 570 * Math.cos(2 * l)
    + 246 * Math.cos(2 * l - 2 * D) - 205 * Math.cos(lp - 2 * D) - 171 * Math.cos(l + 2 * D) - 152 * Math.cos(l + lp - 2 * D)) * 1000;
  return eclipticToEquatorial(lon, lat, r);
}

/** Geocentric Sun position, m. */
export function sunPosition(jd: number): V3 {
  const T = centuries(jd);
  const M = (357.5256 + 35999.049 * T) * DEG;
  const lon = (282.94 + 1.3972 * T) * DEG + M + (6892 * Math.sin(M) + 72 * Math.sin(2 * M)) * ARCSEC;
  const r = (149.619 - 2.499 * Math.cos(M) - 0.021 * Math.cos(2 * M)) * 1e9;
  return eclipticToEquatorial(lon, 0, r);
}

/** Moon velocity by central difference (m/s), for flyby geometry. */
export function moonVelocity(jd: number): V3 {
  const dt = 60 / 86400;
  const a = moonPosition(jd - dt);
  const b = moonPosition(jd + dt);
  return [(b[0] - a[0]) / 120, (b[1] - a[1]) / 120, (b[2] - a[2]) / 120];
}
