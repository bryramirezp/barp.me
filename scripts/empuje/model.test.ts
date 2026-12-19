// Empuje's launch model: the Δv account must close, and the model must behave like real rockets. Run: node --test scripts/empuje/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fly, maxPayload, sweepValues, DEFAULT_DESIGN, type Design } from '../../src/empuje/model.ts';
import { SOURCE_BY_KEY } from '../../src/empuje/sources.ts';

const design = (key: string, more: Partial<Design> = {}): Design => ({ ...DEFAULT_DESIGN(SOURCE_BY_KEY.get(key)!), ...more });
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

test('the Δv account closes: rocket equation = engines = speed gained + gravity + drag + steering', () => {
  for (const key of ['kerosene', 'hydrogen', 'methane']) {
    const f = fly(design(key));
    const dv = f.deltaV;
    assert.ok(rel(dv.engines, dv.rocket) < 0.005, `${key}: ∫T/m ${dv.engines} vs vₑ·ln ${dv.rocket}`);
    assert.ok(rel(dv.speedGained + dv.gravity + dv.drag + dv.steering, dv.engines) < 0.005, `${key}: parts do not add up`);
  }
});

test('a two-stage kerosene rocket reaches orbit on 8.9–9.8 km/s, about a kilometre a second of it lost to gravity', () => {
  const f = fly(design('kerosene'));
  assert.equal(f.outcome, 'orbit');
  assert.ok(f.deltaV.rocket > 8_900 && f.deltaV.rocket < 9_800, `${f.deltaV.rocket}`);
  assert.ok(f.deltaV.gravity > 700 && f.deltaV.gravity < 1_800, `${f.deltaV.gravity}`);
  // what the orbit needs, less the 408 m/s the Earth gives at 28.5°
  assert.ok(Math.abs(f.deltaV.speedGained - (7_790 - 408)) < 200, `${f.deltaV.speedGained}`);
});

test('kerosene payload share is in the range of real rockets (Falcon 9 expendable: about 4 %)', () => {
  const { payload } = maxPayload(design('kerosene'));
  const share = payload / 500_000;
  assert.ok(share > 0.02 && share < 0.06, `${share}`);
});

test('one stage carries less than two', () => {
  assert.ok(maxPayload(design('kerosene', { stages: 1 })).payload < maxPayload(design('kerosene')).payload);
});

test('escaping the Earth costs far more than orbit', () => {
  const orbit = maxPayload(design('hydrogen')).payload;
  const escape = maxPayload(design('hydrogen', { target: 'escape' })).payload;
  assert.ok(escape > 0 && escape < 0.5 * orbit, `${escape} vs ${orbit}`);
});

test('an ion engine cannot lift a rocket: the power plant for that thrust outweighs it', () => {
  assert.equal(fly(design('ion')).outcome, 'engineTooHeavy');
});

test('below 1 g of thrust nothing leaves the pad', () => {
  assert.equal(fly(design('kerosene', { thrustToWeight: 0.9 })).outcome, 'noLiftoff');
});

test('at a fixed specific power, more exhaust speed helps only up to a point: the payload curve has a peak inside the range', () => {
  const values = sweepValues('ve', 14);
  const payloads = values.map((ve) => maxPayload(design('hydrogen', { ve, specificPower: 1e6 })).payload);
  const best = payloads.indexOf(Math.max(...payloads));
  assert.ok(best > 0 && best < values.length - 1, `peak at ${values[best]} m/s: ${payloads.map((p) => Math.round(p / 1000)).join(' ')}`);
});
