// Phase 5: the what-if lab, anchored on NASA's published SLS Block 1 performance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, payloadToTli, liftoffThrustToWeight } from '../../src/vuelo/lab.ts';

const by = Object.fromEntries(STAGES.map((s) => [s.key, payloadToTli(s)]));

test('with the real ICPS the lab finds NASA\'s "more than 27 t" to TLI (27–29 t)', () => {
  assert.ok(by.icps.payload > 27_000 && by.icps.payload < 29_000, `${by.icps.payload}`);
});

test('a light nuclear stage beats the ICPS, a heavy NERVA-class reactor does not', () => {
  assert.ok(by.snre.payload > by.icps.payload);
  assert.ok(by.nerva.payload < by.icps.payload);
  assert.ok(by.magic.payload > by.snre.payload, 'the imaginary stage is the ceiling');
});

test('liftoff thrust-to-weight is the published 8.27 Mlbf over 5.74 Mlb (1.44); without boosters SLS cannot lift off', () => {
  const tw = liftoffThrustToWeight();
  assert.ok(Math.abs(tw.withBoosters - 8.27 / 5.74) < 0.02, `${tw.withBoosters}`);
  assert.ok(tw.coreOnly < 1);
});
