# Vuelo: SLS Artemis I flight simulator, specification

Vuelo (/vuelo/) simulates Artemis I with engineering-level physics, from liftoff to splashdown, and checks itself
against the flight NASA reported. Every number below has a source or is marked **assumption**. Assumptions are the
knobs used to calibrate the model; they are shown on the page, never hidden.

Code: `src/vuelo/` (pure TypeScript, no DOM in the physics). Tests: `node --test scripts/vuelo/` (Node's own runner,
TypeScript run directly). Page: `src/pages/vuelo.astro`.

## Phases

| # | Phase | Done when |
|---|-------|-----------|
| 0 | Data and this spec | every parameter has a source or an assumption label |
| 1 | Physics core: RK4, gravity, atmosphere, drag, thrust | exact cases pass (below) |
| 2 | SLS ascent | Artemis I ascent checks pass (below) |
| 3 | Orbit, perigee raise, TLI, lunar flyby (Earth J2 + Moon + Sun) | flyby checks pass |
| 4 | Skip reentry and heating | entry checks pass |
| 5 | What-if lab | payload to TLI recomputed for alternative upper stages |
| 6 | Flight page | 3D flight, live plots, real events marked |

## Constants

| Quantity | Value | Source |
|---|---|---|
| Earth GM | 398,600.4418 km³/s² | IERS / WGS84 |
| Earth equatorial radius | 6,378.137 km | WGS84 |
| Earth J2 | 1.08263e-3 | EGM96 |
| Earth rotation | 7.2921159e-5 rad/s | IERS |
| Moon GM | 4,902.800 km³/s² | JPL DE440 |
| Sun GM | 1.32712440018e11 km³/s² | JPL DE440 |
| Standard gravity g₀ | 9.80665 m/s² | definition |
| Atmosphere | U.S. Standard Atmosphere 1976 (0–86 km layers; exponential fit above) | NOAA/NASA/USAF 1976 |
| Moon and Sun positions | low-precision analytic series (Meeus, *Astronomical Algorithms*, ch. 47 and 25) | Meeus 1998 |

## Launch

| Quantity | Value | Source |
|---|---|---|
| Liftoff | 2022-11-16 06:47:44 UTC | Wikipedia, Artemis I timeline |
| Pad | LC-39B, 28.6272° N, 80.6208° W | NASA KSC |
| Launch azimuth | about 90° to 95° (eastward, insertion inclination ~28.5–32.5°) | **assumption**, calibrated |

## Vehicle (SLS Block 1, Artemis I)

| Element | Value | Source |
|---|---|---|
| Liftoff mass | 2,603 t | NASA SLS Reference Guide 2022 (Artemis I), p. 8 |
| Core stage | 1,088 t fueled, 85.3 t unfueled; 143.8 t LH2 + 843.7 t LOX | Reference Guide 2022, p. 8 |
| Core stage diameter | 8.4 m | Reference Guide 2022 |
| RS-25 (×4) | 1,852 kN at sea level at launch, 2,279 kN vacuum at 109 % | Reference Guide 2022, p. 8 |
| RS-25 Isp | 366 s sea level, 452.3 s vacuum | Aerojet Rocketdyne via Wikipedia (gap filler) |
| RS-25 throttle range | 67–109 % | Wikipedia (gap filler) |
| RS-25 burn | ~480 s | Reference Guide 2022 |
| Booster (×2) | 726 t loaded, 99.3 t empty; 3.71 m diameter | Reference Guide 2022, p. 9 |
| Booster thrust | 14,679 kN at launch, 16,014 kN maximum, 126 s burn | Reference Guide 2022, p. 9 |
| Booster thrust curve shape | rise, mild bucket, tail-off, scaled to the propellant's total impulse | **assumption** (shape) |
| Booster Isp (vacuum) | ~269 s | Wikipedia, SLS boosters (gap filler) |
| LVSA | 4.5 t | Reference Guide 2022 |
| ICPS | 32.7 t fueled, 3.7 t unfueled; RL10B-2 110 kN | Reference Guide 2022, p. 9 |
| RL10B-2 Isp | 465.5 s | Wikipedia, DCSS (gap filler) |
| Orion stage adapter | 0.8 t | Reference Guide 2022 |
| Orion at liftoff | 35,380 kg, of which LAS 7,711 kg | NASA, Orion by the Numbers (2026) |
| Orion after TLI | 26,536 kg | NASA, Orion by the Numbers |
| Drag coefficient vs Mach | Saturn-V-like curve, peak near Mach 1.2 | **assumption**, calibrated |
| Reference area | core + two boosters, 77 m² | from the diameters above |
| Acceleration limit | RS-25s throttle back so the stack stays at 3.25 g, down to their 67 % floor | inferred from the reported 3.25 g peak (**assumption**) |
| Guidance | vertical rise, pitch kick, gravity turn while boosters burn, then linear-tangent steering; kick angle and the two linear-tangent coefficients are solved so MECO lands on the insertion orbit's perigee, with the core residual below, at the point from which the apogee comes at T+51:33 (the perigee raise burn) | **assumption** for the law (SLS uses open-loop tables then PEG; not published); its three numbers are solved, not tuned |
| Core residual at MECO | 10 t (unusable plus margin): with the engines at their 67 % floor this mass gives the reported 3.25 g | **assumption**, calibrated |

Parts sum to about 2,613 t against the published 2,603 t (0.4 %): the guide calls its data approximate.

## Artemis I reference data (validation targets)

| Event | Real flight | Source | Tolerance |
|---|---|---|---|
| Booster separation | T+2:12 (06:49:56) | Wikipedia timeline | ±5 s |
| SM fairing / LAS jettison | T+3:11 / T+3:16 | Wikipedia timeline | (events only) |
| MECO | T+8:03 (06:55:47) | Wikipedia timeline | ±10 s |
| Insertion speed | 7,796.74 m/s (Earth-relative) | NASA SciTech 2024, NTRS 20230017105 | ±3 % |
| Insertion orbit | 1,806 × 29.6 km (975 × 16 nmi) | SciTech 2024 (its "mi" are nautical: 975 nmi = 1,806 km, matching NSF's "30 × 1805 km" and the IAC paper's 974.5 nmi) | apogee ±5 %, perigee ±25 km |
| Peak acceleration | ~3.25 g, just before MECO | SciTech 2024 | ±0.2 g |
| Perigee raise | 07:40:40–07:41:02 (22 s), perigee to ~185 km (100 nmi) | Wikipedia; IAC 2023, NTRS 20230012789 | perigee ±15 km |
| TLI | 08:17:11–08:35:11 (18 min); the IAC paper says 20 min | Wikipedia; SciTech 2024; IAC 2023 | within the reported 18–20 min |
| Speed at TLI cutoff | 36,484 km/h | Reference Guide 2022 | ±3 % |
| Outbound lunar flyby | 2022-11-21 12:57 UTC, ~130 km above the surface | Wikipedia | target of the TLI solve (no correction burns simulated) |
| Entry interface | 2022-12-11 17:20:11, 121.92 km (400,000 ft), 24,581 mph (10.99 km/s) | AAS 23-363 (NTRS 20230010480); IAC 2023 | start state of phase 4 |
| Splashdown | 17:40:13, 20 min after EI, skip entry | AAS 23-363; IAC 2023 | 20 min ±5 |

## Phase 2 result

MECO T+485.9 s (flight 483), Earth-relative speed 7,780 m/s (7,796.74, −0.2 %), peak 3.25 g held from T+419 s to
MECO, insertion 1,806 × 29.8 km at 172 km altitude and a true anomaly of +36° (so the apogee comes at T+51:33),
inclination 29.4°, max-Q 30.8 kPa at T+59 s.

## Phase 3 result

The ICPS (60.7 t with Orion and the stage adapter) coasts with Earth's gravity and J2 plus the Moon and the Sun
(Montenbruck & Gill series, checked against Meeus example 47.a), raises its perigee at apogee, and burns prograde for
the TLI until a target energy. The TLI energy and a shift of its ignition time are solved, for each launch azimuth, so
the coast passes 130 km above the Moon at 12:57 UTC on 21 November; the azimuth needing the smallest shift is kept.

- Launch azimuth 65°, orbit inclination 31.0°.
- Perigee raise: 22.8 s (flight 22 s), perigee 185.2 km.
- TLI: 1,157 s (19.3 min; reported 18 and 20 min), cutoff at 36,145 km/h (flight 36,484, −0.9 %), C3 ≈ −2.03 km²/s²,
  580 kg of ICPS propellant left.
- Flyby: 130.8 km above the Moon at 12:57:00 UTC, 2.43 km/s relative to the Moon.
- **Discrepancy:** the model's TLI has to start 3 min 12 s before the published 08:17:11. With a purely prograde burn
  at the published time the departure points 12° east of where the Moon is on 21 November and the encounter slips a
  day. The real ICPS burn is guided (its steering is not published) and the real insertion geometry is only given as
  apogee, perigee and speed, so a few minutes of orbital phase (about 12° near perigee) is within what the model can
  not pin down.

## Reentry (phase 4)

| Quantity | Value | Source |
|---|---|---|
| Crew module mass at entry | ~9,300 kg (nominal landed mass 9,299 kg) | Orion by the Numbers |
| Heat shield diameter | 5.0 m | NASA |
| Hypersonic Cd, L/D | ~1.3 and ~0.27 | **assumption** (Apollo-like capsule) |
| Nose radius for heating | ~6 m | **assumption** |
| Stagnation heating | Sutton–Graves convective, k = 1.7415e-4 (SI), plus Tauber–Sutton radiative | Sutton & Graves 1971; Tauber & Sutton, J. Spacecraft Rockets 28(1), 1991 |
| Entry flight path angle | −5.8° | **assumption** (typical lunar return) |
| Parachutes | 2 drogues 23 ft, 3 mains 116 ft; 17 mph at splashdown; ~325 mph before the parachutes | NASA, Orion fun facts |
| Drogue / main deployment | 7.6 km / 1.5 km | **assumption**; the main altitude fitted to the flown ~4 min from drogues to splashdown |
| Splashdown site | 29.0° N, 118.3° W (near Guadalupe Island) | **assumption**: Wikipedia names the area, no coordinates |

## Phase 4 result

Bank angle of the first dive (71.0°) and the entry interface's position (13.9° N, 171.5° W; heading 57.9° assumed) are
solved so the drogues open at 17:36 UTC and Orion lands at the site. Out of the physics: the capsule dips to 58.4 km,
skips back up to 94.5 km, peaks at 4.83 g, sees 286 W/cm² at the stagnation point (convective + radiative) for a
shield surface of 2,503 °C (published ~2,760 °C, −9 %; without radiative heating it would be 1,944 °C), slows to
118 m/s before the drogues (published ~145 m/s) and splashes down at 17:40:35 (flight 17:40:13) at 7.9 m/s (17 mph).

## Exact cases (phase 1)

- Rocket equation: burn in vacuum without gravity; Δv within 0.1 % of Isp·g₀·ln(m₀/m_f).
- Free fall in vacuum: from 1 km, time to fall within 0.1 % of the closed form with constant g (short drop).
- Circular orbit at 400 km: after 10 orbits, radius drift < 0.1 % and specific energy drift < 1e-6 relative.
- Atmosphere: density, pressure and temperature at 0, 11, 20, 32, 47, 51, 71 km within 0.5 % of the 1976 tables.

## What-if lab (phase 5)

The core stage takes up to 60.7 t of upper stack to the insertion orbit (what Artemis I flew, with the 10 t residual
still in the core). For each upper stage, the largest payload that reaches Artemis I's TLI energy is found by
bisection, flying the same perigee raise and TLI as phase 3 with that stage's engine.

| Stage | Engine | Payload to TLI | Sources |
|---|---|---|---|
| ICPS as flown | RL10B-2, 110 kN, 465.5 s | 27.8 t (NASA: > 27 t) | Reference Guide 2022 |
| Small nuclear stage | SNRE, 73 kN, 875 s, 2.5 t engine (**assumption**) | 33.8 t | Borowski & Sefcik 2015, NTRS 20150021287 |
| NERVA-class | 334 kN, 825 s, 10.4 t engine (1960s goal) | 25.3 t | NASA 1970, NTRS 19700004945; DTIC AD0731963 |
| Imaginary ICPS at 875 s | — | 38.8 t | ceiling: the Isp alone |

LH2-only stages fit 17 t of hydrogen in the ICPS envelope; tanks and structure 15 % of that plus 1 t (**assumption**).
Liftoff thrust-to-weight: 1.44 with the boosters (8.27 Mlbf / 5.74 Mlb, as published); 0.65 on the core alone, which
cannot lift off. An RS-25 pushes 66 times its weight; a nuclear thermal engine about 3: that is why nuclear engines
belong in space, not on the pad.

## Flight page (phase 6)

`/vuelo/` runs the whole flight in a Web Worker (`src/vuelo/worker.ts`, about a second) with the stored solutions
(`DEFAULT_MISSION`, `DEFAULT_ENTRY`), so the page shows exactly what the tests check. Five views: liftoff, orbit, to
the Moon, reentry and the lab. The 3D scene (`scene.ts`) turns the Earth with sidereal time, lights it from the Sun's
position at that moment and places the Moon from the same ephemeris; charts (`charts.ts`) mark simulated events as
solid lines and the flight's as dashed ones. Every phase has its "simulation vs Artemis I" table. English and Spanish.

Near the Earth (liftoff, orbit, reentry) the planet is Bateleur's Atlas engine (`planet.ts`): MapLibre GL 5.24 in globe
projection over OpenFreeMap tiles with Bateleur's atmosphere. Trajectories are a three.js custom layer in MapLibre's
globe space (unit sphere, north +Y). MapLibre's globe depth does not match a custom layer's, so the layer finds the eye
from the projection matrix, drops what is behind the planet, and draws lines and the vehicle as clip-space quads at
z = 0. Liftoff and reentry follow the ground (each point at its own time); the orbit is the inertial path at the
current moment, so it turns over the map as the Earth does.
