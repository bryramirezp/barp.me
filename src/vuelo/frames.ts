// Time, frames and orbital elements. ECI here is the true-of-date equatorial frame: x towards the vernal equinox,
// z along Earth's rotation axis. Earth-fixed positions are rotated into it by Greenwich mean sidereal time; for
// one flight the difference from a precise precession-nutation model is far below the model's other errors.

import { MU_EARTH, OMEGA_EARTH, R_EARTH } from './consts.ts';
import { cross, dot, norm, sub, type V3 } from './vec.ts';

/** Julian date from a JavaScript Date (UTC). */
export const julian = (d: Date) => d.getTime() / 86400000 + 2440587.5;

/** Greenwich mean sidereal time, radians (IAU 1982). */
export function gmst(jd: number): number {
  const T = (jd - 2451545) / 36525;
  const s = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - (T * T * T) / 38710000;
  return ((((s % 360) + 360) % 360) * Math.PI) / 180;
}

const F_WGS84 = 1 / 298.257223563;
const E2 = F_WGS84 * (2 - F_WGS84);

/** Earth-fixed position (m) of a point at geodetic latitude/longitude (radians) and height (m). */
export function ecef(lat: number, lon: number, h = 0): V3 {
  const N = R_EARTH / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  return [(N + h) * Math.cos(lat) * Math.cos(lon), (N + h) * Math.cos(lat) * Math.sin(lon), (N * (1 - E2) + h) * Math.sin(lat)];
}

/** Height above the WGS84 ellipsoid (m), close enough for atmosphere and plots (error < 20 m below 1,000 km). */
export function altitude(r: V3): number {
  const rn = Math.hypot(r[0], r[1], r[2]);
  const s2 = (r[2] / rn) ** 2; // sin² of geocentric latitude
  return rn - R_EARTH * (1 - F_WGS84 * s2); // ellipsoid radius at that latitude, to first order in the flattening
}

/** Rotate an Earth-fixed vector into ECI at sidereal angle theta. */
export function ecefToEci(p: V3, theta: number): V3 {
  const c = Math.cos(theta), s = Math.sin(theta);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
}

/** Velocity of a point riding on the rotating Earth, in ECI. */
export const earthSpin = (r: V3): V3 => [-OMEGA_EARTH * r[1], OMEGA_EARTH * r[0], 0];

/** Velocity relative to the rotating atmosphere/ground. */
export const relativeVelocity = (r: V3, v: V3): V3 => sub(v, earthSpin(r));

export interface Elements {
  a: number; // semi-major axis, m
  e: number;
  i: number; // inclination, rad
  /** Apogee and perigee altitudes above the equatorial radius, m (the convention flight reports use). */
  apogee: number;
  perigee: number;
  energy: number; // specific orbital energy, J/kg
}

export function elements(r: V3, v: V3, mu = MU_EARTH): Elements {
  const rn = norm(r);
  const vn = norm(v);
  const energy = (vn * vn) / 2 - mu / rn;
  const h = cross(r, v);
  const hn = norm(h);
  const a = -mu / (2 * energy);
  const e = Math.sqrt(Math.max(0, 1 + (2 * energy * hn * hn) / (mu * mu)));
  return { a, e, i: Math.acos(h[2] / hn), apogee: a * (1 + e) - R_EARTH, perigee: a * (1 - e) - R_EARTH, energy };
}

/** Flight path angle (rad): angle of v above the local horizontal. */
export const flightPathAngle = (r: V3, v: V3) => Math.asin(dot(r, v) / (norm(r) * norm(v)));

/** Seconds from this state until the next apogee (two-body Kepler motion). */
export function timeToApogee(r: V3, v: V3, mu = MU_EARTH): number {
  const el = elements(r, v, mu);
  const rn = norm(r);
  const cosnu = Math.max(-1, Math.min(1, (el.a * (1 - el.e * el.e) / rn - 1) / el.e));
  let nu = Math.acos(cosnu);
  if (dot(r, v) < 0) nu = -nu;
  const E = 2 * Math.atan(Math.sqrt((1 - el.e) / (1 + el.e)) * Math.tan(nu / 2));
  const M = E - el.e * Math.sin(E);
  const n = Math.sqrt(mu / el.a ** 3);
  return ((((Math.PI - M) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / n;
}
