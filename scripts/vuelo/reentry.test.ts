// Phase 4: Orion's skip entry on 11 December 2022 (AAS 23-363, IAC 2023, NASA Orion fun facts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateEntry, DEFAULT_ENTRY, EI_UTC, SPLASH_UTC, SPLASH_SITE } from '../../src/vuelo/reentry.ts';

const r = simulateEntry(DEFAULT_ENTRY);
const at = (t: number) => EI_UTC.getTime() + t * 1000;

test('it skips: dips into the air, climbs back out, then comes down for good', () => {
  assert.ok(r.skipApex && r.skipApex.alt > r.firstDip.alt + 10_000, `dip ${r.firstDip.alt} apex ${r.skipApex?.alt}`);
});

test('drogues open about 17:36 UTC (flight: parachute sequence began 09:36 PST)', () => {
  assert.ok(r.drogue && Math.abs(at(r.drogue.t) - Date.UTC(2022, 11, 11, 17, 36)) < 60_000);
});

test('speed before the parachutes within 25 % of about 325 mph (145 m/s)', () => {
  assert.ok(r.drogue && Math.abs(r.drogue.speed - 145) / 145 < 0.25, `${r.drogue?.speed}`);
});

test('splashdown at 17:40:13 UTC (±90 s) near the landing site', () => {
  assert.ok(r.splash, 'no splashdown');
  assert.ok(Math.abs(at(r.splash!.t) - SPLASH_UTC.getTime()) < 90_000, new Date(at(r.splash!.t)).toISOString());
  assert.ok(Math.abs(r.splash!.lat - SPLASH_SITE.lat) < 0.2 && Math.abs(r.splash!.lon - SPLASH_SITE.lon) < 0.2);
});

test('under the three mains it splashes down within 15 % of 17 mph (7.6 m/s)', () => {
  assert.ok(Math.abs(r.splash!.speed - 7.6) / 7.6 < 0.15, `${r.splash!.speed}`);
});

test('heat shield peaks within 15 % of the published ~2,760 °C (5,000 °F)', () => {
  const c = r.peakHeat.temp - 273.15;
  assert.ok(Math.abs(c - 2760) / 2760 < 0.15, `${c} °C`);
});
