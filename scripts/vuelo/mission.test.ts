// Phase 3: upper stage and the way to the Moon, with the solved mission parameters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateMission, DEFAULT_MISSION, FLYBY_UTC } from '../../src/vuelo/upper.ts';

const r = simulateMission(DEFAULT_MISSION);
const liftoff = DEFAULT_MISSION.ascent.liftoff.getTime();

test('the stored ascent still meets its insertion targets', () => {
  const m = r.ascent.meco!;
  assert.ok(Math.abs(m.apogee - 1_806_000) < 2000 && Math.abs(m.perigee - 29_600) < 25_000);
  assert.ok(Math.abs(m.t - 483) <= 10, `MECO ${m.t}`);
});

test('perigee raise lasts about the flown 22 s (±3 s) and lifts the perigee to 185 km', () => {
  assert.ok(Math.abs(r.prm.end - r.prm.start - 22) <= 3, `${r.prm.end - r.prm.start}`);
  assert.ok(Math.abs(r.prm.perigee - 185_200) < 2000);
});

test('TLI lasts between the reported 18 and 20 minutes', () => {
  const d = r.tli.end - r.tli.start;
  assert.ok(d >= 1080 && d <= 1200, `${d}`);
});

test('speed at TLI cutoff within 3 % of 36,484 km/h', () => {
  assert.ok(Math.abs(r.tli.speed * 3.6 - 36_484) / 36_484 < 0.03, `${r.tli.speed * 3.6}`);
});

test('the ICPS still has propellant after TLI (it flew a disposal burn afterwards)', () => {
  assert.ok(r.icpsPropLeft > 0, `${r.icpsPropLeft}`);
});

test('Orion passes about 130 km above the Moon at 12:57 UTC on 21 November 2022', () => {
  assert.ok(r.flyby, 'no flyby');
  assert.ok(Math.abs(r.flyby!.altitude - 130_000) < 15_000, `${r.flyby!.altitude}`);
  const when = liftoff + r.flyby!.t * 1000;
  assert.ok(Math.abs(when - FLYBY_UTC.getTime()) < 3600_000, new Date(when).toISOString());
});

test('the model needs the TLI less than 5 minutes off the published ignition time', () => {
  assert.ok(Math.abs(DEFAULT_MISSION.tliShift ?? 0) < 300);
});
