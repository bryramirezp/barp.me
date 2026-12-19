// Phase 3: the Moon series against Meeus's worked example 47.a (1992 April 12, 0h TD).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moonPosition } from '../../src/vuelo/ephem.ts';

test('Moon position matches Meeus example 47.a within 0.1° and 500 km', () => {
  const jd = 2448724.5;
  const [x, y, z] = moonPosition(jd);
  const eps = (23.440636 * Math.PI) / 180; // Meeus's true obliquity for that date
  // back to ecliptic coordinates
  const ye = Math.cos(eps) * y + Math.sin(eps) * z;
  const ze = -Math.sin(eps) * y + Math.cos(eps) * z;
  const r = Math.hypot(x, y, z);
  const lon = (((Math.atan2(ye, x) * 180) / Math.PI) + 360) % 360;
  const lat = (Math.asin(ze / r) * 180) / Math.PI;
  assert.ok(Math.abs(lon - 133.162655) < 0.1, `lon ${lon}`);
  assert.ok(Math.abs(lat - -3.229126) < 0.1, `lat ${lat}`);
  assert.ok(Math.abs(r / 1000 - 368409.7) < 500, `r ${r / 1000}`);
});
