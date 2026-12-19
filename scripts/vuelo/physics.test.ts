// Phase 1: the physics core against cases with exact answers. Run: node --test scripts/vuelo/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atmosphere, geometricFromGeopotential } from '../../src/vuelo/atmosphere.ts';
import { earthGravity } from '../../src/vuelo/gravity.ts';
import { rk4, dopri } from '../../src/vuelo/integrate.ts';
import { G0, MU_EARTH, R_EARTH } from '../../src/vuelo/consts.ts';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

test('rocket equation: a vacuum burn without gravity gives Isp·g0·ln(m0/mf)', () => {
  const isp = 452.3, thrust = 2.279e6, m0 = 100000, mf = 40000;
  const mdot = thrust / (isp * G0);
  // y = [v, m]
  const f = (_t: number, y: number[]) => [thrust / y[1], -mdot];
  let y = [0, m0];
  const tb = (m0 - mf) / mdot;
  const n = 2000;
  for (let i = 0; i < n; i++) y = rk4(f, (i * tb) / n, y, tb / n);
  const exact = isp * G0 * Math.log(m0 / mf);
  assert.ok(rel(y[0], exact) < 1e-3, `Δv ${y[0]} vs ${exact}`);
});

test('free fall from 1 km in vacuum matches sqrt(2h/g)', () => {
  const r0 = R_EARTH + 1000;
  const g = MU_EARTH / (R_EARTH * R_EARTH);
  const f = (_t: number, y: number[]) => {
    const a = earthGravity([y[0], 0, 0], false);
    return [y[1], a[0]];
  };
  let y = [r0, 0];
  let t = 0;
  const h = 0.001;
  while (y[0] > R_EARTH) {
    y = rk4(f, t, y, h);
    t += h;
  }
  assert.ok(rel(t, Math.sqrt((2 * 1000) / g)) < 1e-3, `t ${t}`);
});

test('circular orbit at 400 km keeps its radius and energy for 10 orbits (RK4 and Dormand–Prince)', () => {
  const r = R_EARTH + 400e3;
  const v = Math.sqrt(MU_EARTH / r);
  const period = 2 * Math.PI * Math.sqrt((r * r * r) / MU_EARTH);
  const f = (_t: number, y: number[]) => {
    const a = earthGravity([y[0], y[1], y[2]], false);
    return [y[3], y[4], y[5], a[0], a[1], a[2]];
  };
  const energy = (y: number[]) => 0.5 * (y[3] ** 2 + y[4] ** 2 + y[5] ** 2) - MU_EARTH / Math.hypot(y[0], y[1], y[2]);
  const y0 = [r, 0, 0, 0, v, 0];
  let y = y0.slice();
  const h = 2;
  const steps = Math.round((10 * period) / h);
  for (let i = 0; i < steps; i++) y = rk4(f, i * h, y, h);
  assert.ok(rel(Math.hypot(y[0], y[1], y[2]), r) < 1e-3, 'rk4 radius');
  assert.ok(rel(energy(y), energy(y0)) < 1e-6, 'rk4 energy');
  const out = dopri(f, 0, y0, 10 * period, 10, { rtol: 1e-11, atol: 1e-4 });
  assert.ok(rel(Math.hypot(out.y[0], out.y[1], out.y[2]), r) < 1e-3, 'dopri radius');
  assert.ok(rel(energy(out.y), energy(y0)) < 1e-6, 'dopri energy');
});

test('US Standard Atmosphere 1976 matches its tables at the layer boundaries', () => {
  // Geopotential height (m), T (K), p (Pa), rho (kg/m³): the 1976 standard's tabulated values.
  const table: [number, number, number, number][] = [
    [0, 288.15, 101325, 1.225],
    [11000, 216.65, 22632.06, 0.36392],
    [20000, 216.65, 5474.889, 0.088035],
    [32000, 228.65, 868.0187, 0.013225],
    [47000, 270.65, 110.9063, 0.0014275],
    [51000, 270.65, 66.93887, 8.616e-4],
    [71000, 214.65, 3.95642, 6.4211e-5],
  ];
  for (const [h, T, p, rho] of table) {
    const air = atmosphere(geometricFromGeopotential(h));
    assert.ok(rel(air.T, T) < 5e-3, `T at ${h}`);
    assert.ok(rel(air.p, p) < 5e-3, `p at ${h}: ${air.p} vs ${p}`);
    assert.ok(rel(air.rho, rho) < 5e-3, `rho at ${h}: ${air.rho} vs ${rho}`);
  }
  assert.ok(Math.abs(atmosphere(0).a - 340.29) < 0.1, 'speed of sound at sea level');
  assert.equal(atmosphere(2e6).rho, 0);
});
