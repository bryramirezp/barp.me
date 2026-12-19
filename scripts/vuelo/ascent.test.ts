// Phase 2: the SLS ascent against what Artemis I reported (NASA SciTech 2024, NTRS 20230017105; Wikipedia timeline).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAscent } from '../../src/vuelo/ascent.ts';
import { timeToApogee } from '../../src/vuelo/frames.ts';
import * as S from '../../src/vuelo/sls.ts';

const { result: r, converged } = solveAscent();
const m = r.meco!;

test('the parts add up to the published liftoff mass (2,603 t, within 0.5 %)', () => {
  assert.ok(Math.abs(S.LIFTOFF_MASS - 2_603_000) / 2_603_000 < 0.005, `${S.LIFTOFF_MASS}`);
});

test('boosters burn their whole propellant load and separate at T+2:12', () => {
  let burnt = 0;
  for (let t = 0; t < S.SRB_SEP; t += 0.01) burnt += S.srbMassFlow(t) * 0.01;
  assert.ok(Math.abs(burnt - S.SRB_PROP) / S.SRB_PROP < 0.002, `${burnt} of ${S.SRB_PROP}`);
  assert.ok(Math.abs(S.srbThrustVac(1) - S.SRB_F_MAX) / S.SRB_F_MAX < 0.05, 'near the 3.6 Mlbf maximum early on');
});

test('guidance converges on the insertion orbit (1,806 × 29.6 km)', () => {
  assert.ok(converged);
  assert.ok(Math.abs(m.apogee - 1_806_000) < 1000, `apogee ${m.apogee}`);
  assert.ok(Math.abs(m.perigee - 29_600) < 25_000, `perigee ${m.perigee}`);
});

test('MECO within ±10 s of T+8:03 (483 s)', () => {
  assert.ok(Math.abs(m.t - 483) <= 10, `MECO ${m.t}`);
});

test('insertion speed within 3 % of 7,796.74 m/s (Earth-relative)', () => {
  assert.ok(Math.abs(m.speedRel - 7796.74) / 7796.74 < 0.03, `${m.speedRel}`);
});

test('peak acceleration within ±0.2 g of 3.25 g, just before MECO', () => {
  assert.ok(Math.abs(r.peakAccel - 3.25) <= 0.2, `${r.peakAccel}`);
  // The limiter holds the stack at its peak until cutoff: the last second before MECO is still at the maximum.
  const beforeMeco = r.samples.filter((s) => s.t <= m.t).at(-1)!;
  assert.ok(r.peakAccel - beforeMeco.accel < 0.02, `at MECO ${beforeMeco.accel} vs peak ${r.peakAccel}`);
});

test('the propellant closes: the core reaches orbit with its residual still in the tanks', () => {
  assert.ok(m.coreProp > 0, `${m.coreProp}`);
});

test('MECO comes just after perigee, so the apogee falls at the perigee raise burn (T+51:22 to 51:44)', () => {
  const apo = m.t + timeToApogee(m.r, m.v);
  assert.ok(apo > 3082 && apo < 3104, `apogee at ${apo} s`);
});
