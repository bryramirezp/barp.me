// Gravity in an Earth-centred inertial frame (ECI: z along the rotation axis). Point mass plus the J2 term for
// Earth's oblateness, and optional third bodies (Moon, Sun) as perturbations relative to Earth's own acceleration.

import { J2, MU_EARTH, R_EARTH } from './consts.ts';
import type { V3 } from './vec.ts';

export function earthGravity(r: V3, withJ2 = true): V3 {
  const [x, y, z] = r;
  const r2 = x * x + y * y + z * z;
  const rn = Math.sqrt(r2);
  const k = -MU_EARTH / (r2 * rn);
  if (!withJ2) return [k * x, k * y, k * z];
  const zr2 = (z * z) / r2;
  const f = 1.5 * J2 * (R_EARTH * R_EARTH) / r2;
  return [k * x * (1 + f * (1 - 5 * zr2)), k * y * (1 + f * (1 - 5 * zr2)), k * z * (1 + f * (3 - 5 * zr2))];
}

/** Third-body perturbation on a spacecraft at r from a body of parameter mu at rb (both from Earth's centre). */
export function thirdBody(r: V3, rb: V3, mu: number): V3 {
  const d: V3 = [rb[0] - r[0], rb[1] - r[1], rb[2] - r[2]];
  const dn = Math.hypot(d[0], d[1], d[2]);
  const bn = Math.hypot(rb[0], rb[1], rb[2]);
  const kd = mu / (dn * dn * dn);
  const kb = mu / (bn * bn * bn);
  return [kd * d[0] - kb * rb[0], kd * d[1] - kb * rb[1], kd * d[2] - kb * rb[2]];
}
