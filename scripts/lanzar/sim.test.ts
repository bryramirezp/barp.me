// The launch game's physics, flown by a simple autopilot: each rocket must reach orbit the way a player could, and
// the bookkeeping (mass, Δv, prediction, lunar window) must agree with itself. Run: node --test scripts/lanzar/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Flight, guidePitch, predict, lunarWindow, padPosition } from '../../src/lanzar/sim.ts';
import { ROCKETS, liftoffMass, idealDeltaV } from '../../src/lanzar/rockets.ts';
import { advice, moonAdvice } from '../../src/lanzar/advice.ts';
import { norm } from '../../src/vuelo/vec.ts';
import { doseAt, fixed } from '../../src/lanzar/radiation.ts';

const KSC = { lat: 28.6082, lon: -80.6041 };
const EPOCH = Date.UTC(2026, 11, 21, 15, 0, 0);

/** The player's way up: follow the game's guide and drop stages as they empty, until the perigee is out of the air. */
function fly(key: string, payload?: number) {
  const rocket = ROCKETS.find((r) => r.key === key)!;
  const f = new Flight({ rocket, payload: payload ?? rocket.payload.mass, site: KSC, azimuth: 90, epoch: EPOCH });
  f.ignite();
  for (let i = 0; i < 60000 && !f.end; i++) {
    if (f.fuel[f.stage] === 0 && f.stage < f.rocket.stages.length - 1) f.separate();
    f.pitch = f.guide();
    if (f.orbit().perigee > 160_000) {
      f.throttle = 0;
      break;
    }
    f.step(f.stepSize());
  }
  return f;
}

for (const r of ROCKETS) {
  test(`${r.name} reaches orbit with its default payload`, () => {
    const f = fly(r.key);
    assert.equal(f.end, null, `ended: ${f.end?.kind} at T+${f.t.toFixed(0)}`);
    const el = f.orbit();
    assert.ok(el.perigee > 140_000, `perigee ${(el.perigee / 1000).toFixed(0)} km, apogee ${(el.apogee / 1000).toFixed(0)} km, T+${f.t.toFixed(0)}, maxQ ${(f.maxQ / 1000).toFixed(1)} kPa`);
    console.log(`${r.name}: ${(el.apogee / 1000).toFixed(0)} × ${(el.perigee / 1000).toFixed(0)} km at T+${(f.t / 60).toFixed(1)} min, maxQ ${(f.maxQ / 1000).toFixed(1)} kPa, Δv left ${(f.deltaV() / 1000).toFixed(2)} km/s, liftoff ${(liftoffMass(r, r.payload.mass) / 1000).toFixed(0)} t`);
  });
}

/** A slow player who only does what the live hint says, a second late each time: it should still reach orbit. */
for (const r of ROCKETS) {
  test(`following the in-flight hint by hand reaches orbit (${r.name})`, () => {
    const f = new Flight({ rocket: r, payload: r.payload.mass, site: KSC, azimuth: 90, epoch: EPOCH });
    f.ignite();
    let holding = 0; // −1 D, +1 A
    let wait = 0;
    const said = new Set<string>();
    for (let i = 0; i < 200000 && !f.end && f.t < 1500; i++) {
      const dt = 0.05;
      f.step(dt);
      if (holding) {
        f.prograde = false;
        f.pitch = Math.max(-90, Math.min(90, f.pitch + holding * 14 * dt));
      }
      if ((wait -= dt) > 0) continue;
      wait = 1; // a look at the hint every second
      holding = 0;
      const a = advice(f);
      if (!a) continue;
      said.add(a.kind);
      if (a.kind === 'stage') f.separate();
      else if (a.kind === 'cut') {
        f.throttle = 0;
        break;
      } else if (a.kind === 'kick' || a.kind === 'lower') holding = -1;
      else if (a.kind === 'raise') holding = 1;
      else if (a.kind === 'prograde') f.prograde = true;
    }
    const el = f.orbit();
    assert.equal(f.end, null, `ended: ${f.end?.kind} at T+${f.t.toFixed(0)}, hints ${[...said]}`);
    assert.ok(el.perigee > 140_000, `perigee ${(el.perigee / 1000).toFixed(0)} km at T+${f.t.toFixed(0)}, hints ${[...said]}`);
  });
}

for (const late of [0, 3]) test(`following the hints from the pad to the Moon gets within 10,000 km (SLS, cut ${late} s late)`, () => {
  const r = ROCKETS[0];
  const w = lunarWindow(KSC, 90, EPOCH)!;
  const f = new Flight({ rocket: r, payload: r.payload.mass, site: KSC, azimuth: w.azimuth, epoch: w.epoch });
  f.ignite();
  const said = new Set<string>();
  let wait = 0;
  let cutSeen: number | undefined;
  for (let i = 0; i < 400000 && !f.end && !f.has('moon') && f.t < 12 * 86400; i++) {
    // Big steps while nothing is burning, as the player would speed up time.
    const coasting = f.thrust === 0 && f.released;
    const dt = coasting ? 20 : 0.1;
    f.advance(dt);
    if ((wait -= dt) > 0) continue;
    wait = coasting ? 20 : 1;
    const a = advice(f);
    if (a) {
      said.add(a.kind);
      if (a.kind === 'stage') f.separate();
      else if (a.kind === 'cut') f.throttle = 0;
      else if (a.kind === 'kick') f.pitch = 84;
      else if (a.kind === 'prograde') f.prograde = true;
      continue;
    }
    const p = predict(f);
    const m = moonAdvice(f, p.moonAlt, p.moonT);
    if (!m) continue;
    said.add(m.kind);
    if (m.kind === 'stage') f.separate();
    else if (m.kind === 'moonPrograde') f.prograde = true;
    else if (m.kind === 'moonBurn') f.throttle = 1;
    else if (m.kind === 'moonCut') {
      cutSeen ??= f.t;
      if (f.t - cutSeen >= late) f.throttle = 0;
    }
    else if (m.kind === 'moonFuel' || m.kind === 'moonMiss') break;
  }
  assert.equal(f.end, null, `ended: ${f.end?.kind}, hints ${[...said]}`);
  assert.ok(f.has('moon'), `no Moon pass by T+${(f.t / 86400).toFixed(1)} d, hints ${[...said]}`);
  // Apollo crews took 1.8 to 11.4 mGy per mission, there and back, mostly in the belts: a few mSv one way.
  assert.ok(f.has('innerBelt') && f.has('beltsOut'), 'the path crosses the belts');
  assert.ok(f.beltDose > 1 && f.beltDose < 6, `belts ${f.beltDose.toFixed(2)} mSv`);
});

test('SLS liftoff mass is the published 2,603 t (±0.2 %)', () => {
  const r = ROCKETS[0];
  const m = liftoffMass(r, r.payload.mass);
  assert.ok(Math.abs(m - 2_603_000) / 2_603_000 < 0.002, `${m}`);
});

test('mass drops exactly by the propellant burned', () => {
  const r = ROCKETS[1];
  const f = new Flight({ rocket: r, payload: r.payload.mass, site: KSC, azimuth: 90, epoch: EPOCH });
  const m0 = f.mass();
  f.ignite();
  f.advance(30);
  const burned = r.stages[0].prop - f.fuel[0];
  assert.ok(Math.abs(m0 - f.mass() - burned) < 1e-6);
  assert.ok(burned > 0);
});

test('the prediction of a circular orbit closes on itself', () => {
  const r = ROCKETS[1];
  const f = new Flight({ rocket: r, payload: r.payload.mass, site: KSC, azimuth: 90, epoch: EPOCH });
  const rn = 6_778_137;
  f.ignite();
  f.released = true;
  f.r = [rn, 0, 0];
  f.v = [0, Math.sqrt(3.986004418e14 / rn), 0];
  f.throttle = 0;
  const p = predict(f);
  assert.equal(p.end, 'orbit');
  const last = p.points.at(-1)!;
  assert.ok(Math.abs(norm(last) - rn) < 20_000, `radius drift ${(norm(last) - rn).toFixed(0)} m`);
});

test('ideal Δv of a two-stage rocket matches Tsiolkovsky by hand', () => {
  const r = ROCKETS[1];
  const pay = r.payload.mass;
  const [a, b] = r.stages;
  const top = b.dry + b.prop + pay + r.shroud;
  const by = 311 * 9.80665 * Math.log((a.dry + a.prop + top) / (a.dry + top)) + 348 * 9.80665 * Math.log(top / (top - b.prop));
  const dv = idealDeltaV(r, 0, r.stages.map((s) => s.prop), pay, true);
  assert.ok(Math.abs(dv - by) < 1e-6);
});

test('a lunar window puts the Moon in the launch plane', () => {
  const w = lunarWindow(KSC, 90, EPOCH);
  assert.ok(w, 'no window');
  assert.ok(w!.epoch > EPOCH && w!.epoch < EPOCH + 2.5 * 86400_000);
  const r = padPosition(KSC, w!.epoch, 0);
  assert.ok(norm(r) > 6.3e6);
});

test('the ISS takes about 0.5 mSv a day, a little over half of it in the South Atlantic Anomaly', () => {
  const RE = 6378137, MU = 3.986004418e14, OM = 7.2921159e-5;
  const a = RE + 400e3, n = Math.sqrt(MU / a ** 3), inc = (51.6 * Math.PI) / 180;
  let trapped = 0, cosmic = 0, peak = { v: 0, lat: 0, lon: 0 };
  for (let t = 0; t < 86400; t += 10) {
    const u = n * t;
    const r: [number, number, number] = [a * Math.cos(u), a * Math.sin(u) * Math.cos(inc), a * Math.sin(u) * Math.sin(inc)];
    const p = fixed(r, OM * t);
    const d = doseAt(p);
    trapped += (d.trapped * 10) / 3600;
    cosmic += (d.cosmic * 10) / 3600;
    if (d.trapped > peak.v) peak = { v: d.trapped, lat: (Math.asin(p[2] / a) * 180) / Math.PI, lon: (Math.atan2(p[1], p[0]) * 180) / Math.PI };
  }
  const total = trapped + cosmic;
  assert.ok(total > 0.35 && total < 0.7, `${total.toFixed(2)} mSv/day`);
  assert.ok(trapped / total > 0.4 && trapped / total < 0.7, `anomaly share ${(trapped / total).toFixed(2)}`);
  // The worst of it over the South Atlantic and South America.
  assert.ok(peak.lat > -50 && peak.lat < 0 && peak.lon > -90 && peak.lon < 10, `peak at ${peak.lat.toFixed(0)}, ${peak.lon.toFixed(0)}`);
});

test('deep space: cosmic rays only, about 0.8 mSv a day (Artemis I)', () => {
  const d = doseAt([200e6, 0, 0]);
  assert.equal(d.trapped, 0);
  assert.ok(Math.abs(d.rate * 24 - 0.8) < 0.05, `${(d.rate * 24).toFixed(2)} mSv/day`);
});

test('the air shields cosmic rays: about 0.03 µSv/h at sea level, a few at 11 km', () => {
  const at = (h: number) => doseAt([0, 6378137 + h, 0]).rate * 1000; // over the equator, µSv/h
  assert.ok(at(0) > 0.005 && at(0) < 0.08, `sea level ${at(0).toFixed(3)}`);
  assert.ok(at(11_000) > 0.3 && at(11_000) < 6, `11 km ${at(11_000).toFixed(2)}`);
});
