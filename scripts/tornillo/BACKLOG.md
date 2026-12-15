# Tornillo backlog

Tornillo aims at a digital twin of NASA's SLS Block 1 (Artemis I), identified down to the screw. Each part gets an
accurate place in the model and a technical card in English and Spanish.

From 22:00 on 13 Dec 2026 to 22:00 on 14 Dec 2026 an agent loop works through this file, one iteration at a time.

## Each iteration

1. **Pick.** Take the first unchecked item below that adds parts or improves their accuracy (never the Viewer section). Split it if it is too big for one iteration: ideally 4–10 new
   parts, or one accuracy pass.
2. **Research.** Look up facts and dimensions in primary sources first: NASA fact sheets and NTRS reports, Boeing,
   Northrop Grumman, L3Harris/Aerojet Rocketdyne, ESA/Airbus and Lockheed Martin. Wikipedia only fills gaps. Every
   number on a card needs a source; add new sources to the "Sources" list at the bottom. A card never states as fact
   what was not found. Say "schematic" or "in the model" instead.
3. **Model.**
   - **Where the code lives:** `scripts/tornillo/build_sls.py`. Prefer splitting NASA's own meshes, which can be
     found by their chain in `.tornillo-cache/dump.json`. Rebuild only what NASA's model lacks, from published
     dimensions. Hidden parts are fine: Hide, Cut, X-ray and "show alone" reach them.
   - **Rebuild with:** `"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b .tornillo-cache/sls.blend
     --python scripts/tornillo/build_sls.py -- public/tornillo/sls.glb`.
   - **Check placement:** render with `.tornillo-cache/tools/engine2.py` or `check.py`. Parts must sit where they
     belong, not float or cross other parts.
   - **Keep within budget:** the GLB stays under about 6 MB and 1.5 million triangles. Lower `MAX_TRIS` for small
     parts if needed.
4. **Cards.** Write the cards in `src/tornillo/parts.ts` in English and Spanish, each with its `source` (nasa,
   rebuilt or mixed) and facts. If the new part is an outer shell, add its id to `SHELLS` in `src/tornillo/app.ts` so
   x-ray sees through it. (Pull-apart was removed on 14 Dec at the user's request: no offsets any more.)
5. **Copy.** Update the part count wherever the copy states it: `src/tornillo/i18n.ts` lede,
   `src/pages/tornillo.astro` (description, button, About) and the Work card in `src/pages/index.astro`. Also
   update the triangle count in About.
6. **Verify.**
   - **Build:** `npx astro check` must report 0 errors, then run `npm run build`.
   - **Browser:** open http://localhost:4330/tornillo/ (the barp-preview server). Load a new part by its hash. The
     card must open, the console must show no errors, the part must sit right (check with Hide, Cut and X-ray), and the
     Spanish card must read well.
7. **Ship.** Commit on main with a message saying what was added. Push only if step 6 passed. Vercel deploys main
   to barp.me.
8. **Log.** Tick the item here, add a line under "Log" (time, what, parts before → after) and commit that with the
   work.

If an iteration cannot finish cleanly (a broken build, misplaced geometry, facts that cannot be checked), revert
the uncommitted work, note why under "Log", and move to the next item. Never push a broken site.

## Queue

### Accuracy first
- [x] Engine section and boattail: split NASA's boattail into the four engine covers (the domes around each
      powerhead), the base heat shield and the fairing. Check the engine section's height and the RS-25 positions
      against NASA's core-stage figures.
- [x] Core stage, hidden structure: tanks as barrels (5 LH2, 2 LOX), the four domes, LOX outlets, intertank thrust
      beam; the LOX feedline pipes (NASA's model had only their clamps and fairings).
- [x] Propellant feed in the engine section: LH2 aft manifold, four LH2 engine lines, the downcomers split into
      four LOX engine lines, eight prevalves (routing schematic).
- [ ] LOX anti-vortex baffles (no SLS source yet: NTRS only has Ares I baffle CFD and an SLS LOX slosh-damping
      mention, 20160009698).
- [ ] Scale: NASA's model is about 95.5 m tall against 98 m published, and the core spans 5.35–64.1 m (58.8 m)
      against 64.6 m. Find which sections are short before rescaling anything.
      Lead (14 Dec): NASA publishes only the total (212 ft / 64.6 m) and the make-up (10 barrels, 4 domes, 7 rings;
      fact sheet labels "5 Barrels 2 Rings 2 Domes", "2 Barrels 2 Rings 2 Domes", "1 Barrel 2 Rings", "1 Barrel
      1 Ring"). If every barrel is 22 ft (6.7 m) like the first LH2 one, the model's LH2 barrels (5 x 6.44 m) are
      1.3 m short and its LOX barrels (2 x 5.1 m) 3.2 m short, which would explain most of the 5.8 m. Unconfirmed
      for the LOX barrels: find a NASA/Boeing figure before moving anything.
      Second lead (14 Dec 11:35): NASA's "piece by piece" feature gives the LH2 tank as "more than 130 feet" (39.6 m)
      tall; in the model it spans 10.2-46.8 m with its domes, 36.6 m (120 ft), so it is at least 3 m short. Still no
      LOX tank, intertank or engine section length.
      Found (14 Dec 13:20), NASA SLS Reference Guide (Artemis II), pp. 34-36: engine section 6.86 m (one barrel), LH2
      tank 39.6 m (5 barrels of 6.7 m), intertank 6.64 m, LOX tank 16 m (2 barrels of 4.75 m), forward skirt 3.17 m;
      the 212 ft (64.6 m) runs from the forward skirt to the engines' exit plane. Model (barrels): engine section 6.9
      (ok), LH2 5 x 6.44 = 32.2 (1.3 short), intertank 6.2 (0.44 short), LOX 2 x 5.1 = 10.2 (0.7 LONG), forward skirt
      3.1 (ok); nozzle exit 0.83 to skirt top 64.1 = 63.27 m, so the core is only 1.33 m short, not 5.8 (the earlier
      figure measured from the heat shield, not the nozzle exit). Also: LVSA 8.1 vs 8.38 m, boosters 53.3 vs 53.9 m,
      RS-25 4.64 vs "roughly" 4.3 m. Next: a rescale pass would stretch the LH2 barrels and intertank and shrink the
      LOX barrels, shifting everything above them (boosters' forward attach, downcomers, upper stack); cards now
      state the published heights next to the model's.
- [x] Core stage systems (engine section): thrust structure, 4 TVC platforms with their CAPUs, 5 helium bottles.
- [ ] Engine section height (done 14 Dec: 6.86 m published, 6.9 m in the model) and RS-25 positions against published figures (no figure found yet; NTRS base-heating
      papers are over 10 MB, try another route). Where the 8 small "TSM_parts" clusters around the barrel at
      z 6.7–7.0 really belong (now filed under the tail service mast plates).
- [x] Core avionics: NASA says the intertank houses avionics and the stage carries the flight computers; find
      where they sit before modelling.

### Boosters
- [x] Inside each five-segment booster: PBAN propellant grain (its star-shaped forward bore), case insulation, the
      igniter at the forward end.
- [x] Booster nozzle in detail: flex bearing, throat, exit cone, nozzle extension. Aft skirt TVC hydraulics (power
      units, fuel tanks).
- [x] Booster attachments: forward attach to the intertank, aft attach struts (upper, diagonal, lower).
      Separation hardware.

- [x] Booster avionics (added 14 Dec): NASA says each booster's forward skirt houses its avionics, which talk to the
      SLS avionics, watch the booster and steer the nozzle; 80 % of control authority for the first two minutes. No
      count, size or layout found: modelled as four boxes on a shelf ring, schematic. (The July 2024 booster fact sheet
      PDF did not yield text; try it for more.)

- [x] RS-25 oxidizer heat exchanger (added 14 Dec): NTRS 19950017018 puts the GOX heat exchanger coil in the hot-gas
      manifold's oxidizer bowl, fed by the HPOTP turbine exhaust; NTRS 19920066434: GOX pressurises the POGO accumulator
      through the GOX control valve. Coil modelled (size schematic). POGO accumulator added 19:42 from Wikipedia's RS-25
      article (just upstream of the HPOTP, no membrane, helium and GOX charge, baffles; size not found, schematic).

- [x] ESM solar array drives (added 14 Dec): ESA's power page gives the two-axis SADM (inner -35/+25 degrees, outer
      360), power through the rotating joints, SADE electronics. One per wing at its root, place and size schematic.
      Not found: builder, mounting, hinges, launch hold-downs.
      Power electronics added 19:55: PCDU and SADE as two boxes above the tanks (ESA, NASA; sizes and places schematic).

- [x] Orion parachute mortars (added 14 Dec): NASA crew module page: drogues and pilots are mortar-deployed (100 and
      112 ft/s), mortars by GD-OTS through Lockheed Martin; forward bay cover chutes use pyrotechnic linear thrusters.
      One tube per mortar-deployed pack, schematic. Left: the linear thrusters (no count or size found).

### Upper stage
- [ ] ICPS (nozzle done; rest needs the Delta IV payload planners guide): RL10B-2's extendable nozzle, its LH2 and LOX tanks with their domes, helium bottles, hydrazine attitude
      control thrusters, avionics.
- [x] LVSA and frangible joint separation system; OSA with the CubeSat dispensers placed as flown. (Flown layout
      not found: slots spread evenly. The SLS Mission Planner's Guide, ESD 30000, may have it.)

### Orion
- [x] European Service Module: the main engine (OMS-E), 8 auxiliary thrusters, 24 RCS thrusters, 4 propellant
      tanks, the 4 solar array wings (3 panels each) as stowed, the spacecraft adapter.
- [x] Crew module (forward bay, chutes, RCS, windows, side hatch and seats done; sizes and places schematic): forward bay (parachutes: 2 drogue, 3 pilot, 3 main; the docking hatch), 12 RCS thrusters,
      windows, side hatch, 4 seats inside.
- [x] Launch abort system detail (ACM valves and jettison nozzles split; abort motor checked: 5.2 m x 0.92 m in the
      model against NASA's 17 x 3 ft; NASA gives no ACM or jettison motor size): the abort motor's 4 reverse-flow nozzles, the attitude control motor's 8
      valves, the jettison motor's 4 nozzles. Check heights against NASA/Northrop figures.

- [x] ESM consumables and thermal control (added 14 Dec): four water tanks, three oxygen and one nitrogen tank, six
      body-mounted radiators (ESA; sizes from volumes, places schematic). Helium pressurant tanks left: ESA names them
      but gives no count.

- [x] Crew module uprighting system (added 14 Dec): five airbags in containers on top of the capsule, five helium
      bottles (places schematic). Left: the ARDE nitrox tank for life support (NASA names one; place not found).

- [x] ESM primary structure (added 14 Dec): six longerons, tank bulkhead, lower platform (NASA/Airbus 2014; shear webs
      not modelled, sizes schematic).

- [x] Crew module thermal protection (added 14 Dec): the heat shield's 186 Avcoat blocks and the back shell's AETB-8 tiles
      as parts of their own (NASA crew module page; both layouts schematic, 667 tiles of 20 cm fit the model's cone).

- [x] Core stage joining rings (added 14 Dec): NASA's seven rings, placed by the reference guide's breakdown figure
      (engine section 1, LH2 2, intertank 0, LOX 2, forward skirt 2; cross-section and the engine section's end schematic).

- [x] Orion forward bay cover (added 14 Dec): split from the crew module shell above the windows with its own 158 tiles
      (NASA: same tiles as the back shell, protects the parachutes, jettisoned at about 23,000 ft; lower edge schematic).

- [x] ESM helium tanks and propellant tank size (added 14 Dec): ESA's propulsion page gives two high-pressure helium
      tanks and the propellant tanks' size (1,154 x 2,542 mm, 1 cm walls); helium tanks' size and place schematic.

- [x] Orion pressure vessel (added 14 Dec): NASA's seven aluminium elements (3 AMRO cone panels; Ingersoll barrel,
      tunnel, forward and aft bulkheads); six modelled inside the shell, the tunnel being its own part; sizes schematic.

- [x] LAS hatch and side hatch alignment (added 14 Dec; done 19:20, the build takes 4 min 45 s, so the earlier "stall" was likely a kill before it finished): NASA's model has the fairing's hatch (mesh "Hatch" under
      Dummy_NewS, with the skin panel Box11394) at 251.8 degrees, z 81.66-82.78; the rebuilt crew module side hatch sits at
      0 degrees. Split "Hatch" into 'las-hatch' (NASA: one of Orion's three hatches, closed by the ground crew after the
      side hatch), then turn the side hatch, its window, the tile gap and the seats to 251.8 degrees. Tried 14 Dec 18:10:
      the build then stalled in bpy.ops.object.join() (over 10 minutes, cause not found); reverted, nothing shipped.

- [ ] Crew module adapter (added 14 Dec 19:30): NASA's ESM page: it joins the service module to the capsule, houses
      electronics for communications, power and control and the umbilical connector (electrical, data, fluid). No size
      or builder given. The model has no room for it: ESM longerons and RCS pods reach 80.95 m, the heat shield starts at
      81.05 m. NASA's 4.79 m service module against ESA's 4 m ESM hints at about 0.8 m for the adapters; find the CMA's
      height before shrinking the ESM body (4.1 m in the model) or raising the crew module.

### Cameras and markings
- [x] Onboard cameras (NASA SLS Reference Guide: 4 on the engine section looking forward, 2 on the intertank looking
      aft, 2 inside the LVSA): NASA's camera housings split by section; the LVSA pair rebuilt.
- [ ] Photogrammetric markings (Artemis I guide: 0.5 cm to 0.9 m, booster checkers 0.6 x 3.3 m; LVSA 8 inside,
      ICPS 12, ESM forward bay 30, spacecraft adapter 12, jettison panel 1 12): find the Artemis I layout before drawing
      any.

### Viewer
Not for the loop: the scheduled sessions only add parts and improve cards (user's decision, 14 Dec 17:30). Viewer features
are built only when the user asks in a live session; any item added here stays out of the loop's queue.

- [x] Hide a part (asked for 14 Dec): "Hide" on the card and the H key hide the whole part with its copies, so what is
      behind or inside shows; "Show hidden (n)" in the dock brings them all back; hidden parts are struck through in
      the list, and picking one there shows it again.
- [x] Section cut, second version (14 Dec; the camera-facing first one was disliked): a plane fixed in the scene,
      horizontal or vertical, slid across the model's extent like 3DHOP's sections; "Flip side"; the back faces right
      at the plane are hatched as the wall in section (BioDigital's naive-cap idea, banded since shells have no
      thickness), the inside drawn darker; an accent outline marks the plane. Dock regrouped: cut panel above,
      "Reset view" instead of the house icon, buttons no longer selectable as text.
- [x] Next viewer ideas (x-ray, view link and measuring done 14 Dec): x-ray (outer shells see-through), a link that keeps the view and hidden parts, measuring.
- [x] Parts list search and sub-groups once the list passes about 90 parts. (Checked in the browser 14 Dec: "valv" and
      "paracaídas" filter the Spanish list and hide empty headings; clearing it brings back all 136.)
- [x] Next-level breakdowns (turbopump rotors, main injector, ASI, chamber liner, nozzle tubes, preburner injectors and baffles done): RS-25 turbopump internals (impellers, turbine disks), injector elements, the 1,080
      nozzle tubes as a pattern.

## Log

- 2026-12-13 21:40 · RS-25 split into 17 parts each · 50 → 63
- 2026-12-13 22:08 · Boat-tail in four quarters, engine-mounted heat shields, thrust structure, TVC platforms, CAPUs, helium bottles · 63 → 68
- 2026-12-13 22:20 · Tank barrels, four domes, LOX outlets, intertank thrust beam, rebuilt feedline pipes · 68 → 74
- 2026-12-14 08:35 · LH2 aft manifold, LH2 and LOX engine lines, LH2 and LOX prevalves · 74 → 79. Committed but not
  pushed: the barp-preview server start was declined in this unattended run, so the browser check could not run
  (astro check 0 errors, build OK, GLB ids match the cards). Next session: verify in the browser, then push.
- 2026-12-14 08:40 · Scale: per-section lengths not found on NASA's core stage page or fact sheet; lead noted under the
  item, nothing rescaled · 79 → 79
- 2026-12-14 09:15 · Baffles and engine-section height re-searched, still no SLS source; skipped. Core avionics: three
  flight computers and the redundant INU in the forward skirt, four intertank racks, two engine-section racks (boxes
  and places schematic: NASA names only the section) · 79 → 83. Committed but not pushed: barp-preview start was
  declined again, so no browser check (astro check 0 errors, build OK, GLB ids match the 83 cards).
- 2026-12-14 09:20 · Booster insides: PBI-NBR case insulation, 12-fin forward star grain, round-bore grain in the aft
  and centre segments, centre-segment inhibitors, igniter with its safe-and-arm (sizes schematic) · 83 → 88. Not
  pushed, same reason (astro check 0 errors, build OK, GLB ids match the 88 cards).
- 2026-12-14 09:27 · Booster nozzle split: exit cone, throat and nose (throat set by the 7.2 expansion ratio), flex
  bearing, cowl, motor aft dome; two hydrazine hydraulic power units per aft skirt (Shuttle layout; SLS count not
  found) · 88 → 93. About copy now 930,000 triangles, 3.3 MB. Not pushed, same reason.
- 2026-12-14 09:34 · Booster attachments: NASA's aft struts split from their attach ring, the core's forward
  ball fittings split from the intertank, four frangible bolts per booster (placed schematically) · 93 → 96. Not
  pushed, same reason.
- 2026-12-14 09:38 · ICPS, part 1: RL10 nozzle extension split into its three cones, NASA's small tank by the LOX
  tank split out (contents unknown), cards updated with NASA and IAC figures · 96 → 98. Not ticked: helium bottles,
  hydrazine thrusters and avionics not found (Delta IV payload planners guide is over the 10 MB fetch limit). Not
  pushed, same reason.
- 2026-12-14 09:44 · LVSA frangible joint, OSA dispenser brackets and CubeSat deployment avionics; LVSA, OSA and
  CubeSat cards updated from NASA pages · 98 → 101. Not pushed, same reason.
- 2026-12-14 09:52 · ESM: wings as 4 × 3 stowed panels, four 2,000 L propellant tanks, 8 auxiliary thrusters, 24 RCS
  thrusters in 6 pods (places schematic); spacecraft adapter not split (no separate NASA mesh found) · 101 → 104.
  Found: the ESM main engine (75.5-76.85) crosses NASA's OSA diaphragm; check the OSA's height before moving either.
  Not pushed, same reason.
- 2026-12-14 09:56 · Crew module, part 1: docking tunnel, the eleven parachutes in four parts (3 forward bay cover,
  2 drogue, 3 pilot, 3 main) and 12 RCS thrusters (packs and places schematic) · 104 → 110. Windows, side hatch and
  seats left: no counts or sizes found yet. Not pushed, same reason.
- 2026-12-14 09:59 · LAS: attitude control valves and jettison motor nozzles as their own parts (NASA: 8 valves,
  ~30 s burn) · 110 → 112. LAS and motor heights: no NASA/Northrop figure found. Not pushed, same reason.
- 2026-12-14 10:03 · RS-25 turbopump rotors: fuel pump's three impellers and two-stage turbine, oxidizer pump's main
  and boost impellers and turbine, each with its shaft (sizes schematic) · 112 → 116. About copy now 950,000
  triangles, 3.4 MB. Not pushed, same reason.
- 2026-12-14 10:05 · Parts list search: a field above the list keeps the parts whose English or Spanish name or id holds
  every word typed (case and accents ignored), hiding empty groups · 116 → 116. Never tried in a browser: check it
  first next session (type "valv", "paracaídas", clear it, switch language).
- 2026-12-14 11:13 · Crew module, part 2: four cone windows plus the hatch window, the side hatch, four crew seats
  (NASA counts and seat layout; sizes and places schematic) · 116 → 119. Not pushed: barp-preview start declined again,
  no browser check (astro check 0 errors, build OK, GLB ids match the 119 cards). Branch is now 14 commits ahead.
- 2026-12-14 11:20 · RS-25 chamber, next level: liner with its ~390 cooling channels as ribs, main injector (faceplate
  and 420 elements in rings, count schematic: no NASA count found, NTRS scans have no text layer), augmented spark
  igniter at its centre · 119 → 122. About copy now about 1 million triangles, 3.7 MB. Not pushed, same reason.
- 2026-12-14 11:22 · Parts list sub-groups: Orion, core, engines and boosters split under small headings (SUBGROUPS in
  parts.ts, each starting at a part id); search hides empty headings · 122 → 122. Not tried in a browser: check
  headings, search ("valv") and the Spanish list next session. Not pushed, same reason.
- 2026-12-14 11:27 · RS-25 nozzle's 1,080 A-286 coolant tubes as a ribbed skin inside NASA's nozzle (profile sampled
  from its mesh) · 122 → 123. About copy now about 1.1 million triangles, 4.1 MB. Not pushed, same reason.
- 2026-12-14 11:30 · LAS heights: the abort motor in the model (5.2 m long, 0.92 m wide) matches NASA's 17 x 3 ft; no
  size published for the ACM or jettison motor, left as they are. Cards gain NASA's burn times, masses and propellants
  for the three motors · 123 → 123. Not pushed, same reason.
- 2026-12-14 11:35 · ICPS re-searched (fact sheet, AIAA guide 403, DCSS pages): still no count or place for its helium
  bottles, hydrazine bottles or thrusters, nothing modelled. Scale: LH2 tank at least 3 m short against NASA's
  "more than 130 feet", noted under the item, nothing rescaled · 123 → 123. Session ends 19 commits ahead of origin.
- 2026-12-14 13:15 · RS-25 preburner injectors: fuel preburner's 264 coaxial elements and 3 baffles, oxidizer preburner's
  coaxial elements (120 in the model, NASA count not found) and 3 baffles, the two preburner spark igniters, the main
  injector's 1 circular and 5 radial baffles (NTRS 19850008631, 19840011401; sizes schematic) · 123 → 127. About copy
  now 4.3 MB. Not pushed: barp-preview start declined again, no browser check (astro check 0 errors, build OK, GLB ids
  match the 127 cards).
- 2026-12-14 13:18 · Scale, research pass: NASA's SLS Reference Guide gives every core section's height; the model's
  core is 1.33 m short (not 5.8 m): LH2 barrels and intertank short, LOX barrels 0.7 m long. Published heights added
  to the five section cards next to the model's; nothing rescaled · 127 → 127. Not pushed, same reason.
- 2026-12-14 13:19 · ICPS cards from NASA's SLS Reference Guide: 5.09 m diameter, LH2 tank lengthened 46.7 cm, a second
  hydrazine bottle (two in all; places still not found, nothing modelled), RL10 in-flight helium injector purge for
  restarts (the card had credited the restart to the LH2 vent valve) · 127 → 127. Not pushed, same reason.
- 2026-12-14 13:35 · Cameras: NASA's camera housings split into the engine section's four, the intertank's four (the
  guide lists two) and one near the forward skirt top (role not found); two LVSA cameras rebuilt inside the adapter
  (places schematic). Avionics cards gain NASA's counts (26 systems in the intertank, 10 in the engine section)
  · 127 → 130. Not pushed, same reason.
- 2026-12-14 13:36 · NASA's Artemis I SLS Reference Guide checked: it confirms the section heights (6.9, 39.7, 6.7,
  15.6, 3.2 m) and the eight cameras for Artemis I; markings counts noted. Rescale still not done: stretching the LH2
  barrels and intertank lifts the boosters' forward attach about 1.4 m while the boosters grow only 0.6 m, so the
  booster-to-core heights need a source first (NTRS 20240016417, read 13:40, gives none: try the SRB attach ring or
  the ML vehicle support posts) · 130 → 130. Session ends 25 commits ahead of origin.
- 2026-12-14 15:12 · Research: LOX anti-vortex baffles still only in Ares I CFD (NTRS 20170001512, 20170001497);
  scale blocker unchanged, but NASA's guide places the aft attach rings 20 ft (6 m) aft of the Shuttle ET location, on
  the engine section, and the booster's aft struts on its aft segment (no heights). Intertank strakes (2.3 m) are an
  Artemis II change, so not modelled · 130 → 130. barp-preview start declined again: no browser check.
- 2026-12-14 15:18 · ESM consumables: four water tanks (240 L), three oxygen tanks (90 kg) and one nitrogen tank
  (30 kg), six radiators on the module's side (ESA; NTRS 20140008543 for the two loops) · 130 → 133. Not pushed: no
  browser check (astro check 0 errors, build OK, GLB ids match the 133 cards). GLB 4.3 MB.
- 2026-12-14 15:23 · Crew module uprighting system: five airbag containers above the parachute packs, five helium
  COPVs from ARDE (NASA; sizes and places schematic) · 133 → 135. Not pushed, same reason (astro check 0 errors,
  build OK, GLB ids match the 135 cards).
- 2026-12-14 15:24 · Core cards, accuracy pass from the guide's core stage facts: tank shrinkage when filled (LH2
  15 cm, LOX 3.8 cm), the raceway's bellows and slip joints, 562 cables / 72 km / 775 sensors / 100,000 clamps, 231
  cables in the engine section. Left the intertank's "more than 7,500" fasteners: the guide says roughly 14,500
  "drilled and filled"; find which counts what before changing it · 135 → 135. Not pushed, same reason.
- 2026-12-14 15:29 · ESM primary structure as one part: six longerons, the tank bulkhead under the propellant and
  consumables tanks, the lower platform above the main engine (NTRS 20140008543; sizes schematic); ESM card gains ESA's
  11 km of cabling · 135 → 136. Not pushed, same reason (astro check 0 errors, build OK, GLB ids match the 136 cards).
- 2026-12-14 15:29 · Intertank fasteners settled: NASA's Michoud pages give 7,500 bolts joining the eight panels; the
  reference guide's roughly 14,500 counts every fastener drilled and filled. Card shows both · 136 → 136. Not pushed,
  same reason.
- 2026-12-14 15:30 · TVC cards from NTRS 20230001023: each hydraulic system's components (pumps, reservoir,
  accumulators, heat exchanger), single fault tolerance, the four Ares I-derived actuator controllers. The paper has
  no engine positions or spacing · 136 → 136. Not pushed, same reason.
- 2026-12-14 15:31 · ICPS: ULA's Delta IV user's guide (June 2013) downloaded with curl at last (16.5 MB): it gives the
  stage's pressurization (hydrogen bleed for LH2, helium for LOX, 4,500 psi COPVs), boil-off settling thrusters and
  the 5 m stage's longer LOX tank, all now on the cards. Still no place or count for the ICPS's own bottles or
  thrusters (the parts list's columns come out scrambled), nothing modelled · 136 → 136. Not pushed, same reason.
- 2026-12-14 15:32 · Crew module cards from NASA's crew module page: ~1,300 AETB-8 back shell tiles (8 x 8 in), seven
  friction-stir welds in the pressure vessel (33 originally), 186 Avcoat blocks on the heat shield · 136 → 136.
  Not pushed, same reason. Next idea: the back shell tiles and the heat shield's 186 blocks as patterns.
- 2026-12-14 15:32 · Orion cards from NASA's "Orion by the Numbers" (2026): crew module 3.35 m tall (about 3.5 m in the
  model), 10,387 kg; service module 4.79 m (4.1 m body in the model), 15,604 kg; fairings 454 kg; about 15,000 solar
  cells · 136 → 136. Not pushed, same reason.
- 2026-12-14 15:33 · Session ends 35 commits ahead of origin, nothing pushed: barp-preview start declined again. Every
  remaining queue item still lacks a source (baffles, booster attach heights, RS-25 spacing, ICPS bottle places,
  markings layout) or needs a browser (parts list search and sub-groups).
- 2026-12-14 15:50 · Browser check at last (barp-preview started): all 136 cards open by hash with their own title, no
  console errors; new ESM and uprighting parts checked pulled apart, shown alone and in Spanish; parts list search and
  sub-groups work. Pushed all 36 commits. From now on: verify, push and check barp.me after every item.
- 2026-12-14 16:33 · Viewer: hide a part (card button and H key), "Show hidden (n)" in the dock, hidden parts struck
  through in the list; dock kept on one line on desktop, wraps on phones; keydown handler no longer throws on
  non-element targets. Checked in the browser (desktop and 375 px, English and Spanish) · 136 → 136.
- 2026-12-14 16:37 · Viewer: section cut through the orbit point, always facing the camera, with a depth slider and the C
  key; picking skips the removed side. Checked in the browser (whole rocket, ESM close-up, clicking a tank through the
  cut, depth, C key, Spanish, 375 px) · 136 → 136.
- 2026-12-14 16:48 · Fix: the left booster had no case. Its segments, field joints, skirts, nose and TVC actuators were
  built on the right booster's axis (a stale x from the previous loop, since the 09:34 attachments change), so the
  left one showed its dark insulation. Each booster's case now uses its own axis · 136 → 136.
- 2026-12-14 16:56 · Viewer: section cut rebuilt as a fixed, sliding plane (horizontal rises bottom to top, vertical
  goes front to back, flip side) with hatched cut walls and an outlined plane; camera tilts to look down on a horizontal
  slice; dock regrouped. Checked in the browser (whole rocket both ways, ESM close-up, click through, C key, flip,
  Spanish, 375 px) · 136 → 136.
- 2026-12-14 17:12 · Viewer: x-ray (dock button and X key) turns 29 outer shells see-through (tank barrels and domes,
  skirts, intertank, engine section, boattail, booster cases and insulation, LVSA, OSA, ESM fairings and body, crew
  module, LAS shells); clicks go through them to the parts inside. Checked in the browser (whole rocket, upper stack,
  click through the fairing, Spanish, 375 px, no console errors) · 136 → 136.
- 2026-12-14 17:16 · Viewer: "Link" in the dock copies a URL (?v= camera target and position, a= pull-apart, cut=
  axis,position,flip, x=1, hide= ids, plus the part's #hash) that reopens the same view; if the clipboard is refused the
  URL goes to the address bar. Plain #part links unchanged. Checked in the browser (link built after pull-apart, cut,
  x-ray, a hidden engine part and a picked ESM tank, reloaded to the same view; Spanish; 375 px) · 136 → 136.
- 2026-12-14 17:15 · Viewer: "Measure" (dock button and M key): click two points on the model for the straight distance
  plus its vertical and horizontal parts, dots and line drawn over everything, label over the line's middle; a third
  click starts again, Esc stops, pulling apart clears it. Checked in the browser (43.0 m along the core, Spanish with
  decimal commas, 375 px, no console errors) · 136 → 136.
- 2026-12-14 17:35 · Crew module thermal protection: the heat shield's 186 Avcoat blocks in six rings (counts by area)
  standing 2.5 cm proud of a now dark carrier (titanium skeleton, composite skin, filled gaps), and 667 AETB-8 tiles of
  20 cm in rows up the cone, clear of windows, hatch and thrusters (NASA: about 1,300, 8 x 8 in on average; layouts not
  published). Crew module shell now gray under its silver tiles; tiles join x-ray. About copy: 1.2 million triangles,
  4.5 MB. Checked in the browser (both cards by hash, pulled apart, Spanish, no console errors) · 136 → 138.
- 2026-12-14 17:43 · Core stage's seven joining rings, one part with seven copies: two per tank where the domes meet the
  barrels, two on the forward skirt (both ends), one at the engine section's forward end (NASA SLS Reference Guide,
  Artemis II, p. 35 figure; the core fact sheet: rings trimmed at Michoud's ring machining centre). 30 x 7.5 cm, inside
  the wall, schematic. Checked in the browser (all seven copies by hash, x-ray, Spanish, no console errors) · 138 → 139.
- 2026-12-14 17:52 · Orion forward bay cover as its own part: the cone above the pressure vessel's forward bulkhead
  (schematic edge on a tile row line, 83.4 m) with its 158 tiles; the back shell keeps 509. Added to x-ray. Card text
  written for the viewer without pull-apart ("hide it to see the parachutes"). Checked in the browser (card by hash,
  x-ray, hidden with the ogive to show the parachutes, Spanish, no console errors) · 139 → 140.
- 2026-12-14 17:58 · ESM: two high-pressure helium tanks (ESA propulsion page; spheres on the module's axis, size and
  place schematic); the four propellant tanks resized to ESA's 1,154 x 2,542 mm (were 1.2 x 2.17 m from the volume),
  card gains size and 1 cm walls. Checked in the browser (helium card by hash, x-ray with wings and radiators hidden,
  Spanish, no console errors) · 140 → 141.
- 2026-12-14 18:06 · Orion pressure vessel inside the crew module shell: aft bulkhead, barrel, the cone's three panels
  split at their weld lines and the forward bulkhead (NASA crew module page; the tunnel is the docking tunnel part;
  shape schematic, clear of the seats, hatch and windows). Checked in the browser (card by hash, x-ray, Spanish, no
  console errors) · 141 → 142.
- 2026-12-14 18:31 · LAS hatch: NASA's fairing hatch found (251.8 degrees, under Dummy_NewS) and the side hatch found
  misaligned (0 degrees); the split plus the realignment made the Blender build stall in object.join() (killed after 10
  minutes, again at 3 minutes with only the Hatch mesh split). Reverted, queued with the details above · 142 → 142.
- 2026-12-14 18:32 · Session ends (17:07-18:32): x-ray, view link and measuring (before the 17:30 rule that keeps the loop
  to parts), then Avcoat blocks and back shell tiles, core joining rings, forward bay cover, ESM helium tanks with the
  propellant tanks at ESA's size, Orion pressure vessel · 136 → 142.
- 2026-12-14 19:20 · LAS hatch: NASA's fairing "Hatch" split out as its own part (NASA crew module page: one of three
  hatches, closed by the ground crew after the side hatch); the side hatch, its window, the tiles' gap and the four seats
  turned to face it at 251.8 degrees, hatch centre lowered to 82.25 m to match. No stall: the build takes 4 min 45 s
  either way. Not pushed: barp-preview start declined and nothing on port 4330, so no browser check (astro check 0
  errors, build OK, GLB ids match the 143 cards, placement checked in Blender renders) · 142 → 143.
- 2026-12-14 19:27 · Booster avionics in each forward skirt (NASA booster and avionics pages; four boxes on a shelf
  ring above the igniter, schematic) · 143 → 144. Not pushed, same reason (astro check 0 errors, build OK, GLB ids
  match the 144 cards, placement checked in a Blender render).
- 2026-12-14 19:32 · Crew module adapter researched (NASA ESM page) but not modelled: no room between the ESM's top
  and the heat shield, no height published; queued. ESM card gains the two adapters and the CMA's role, fairing card
  NASA's SAJ name and 17 ft housing · 144 → 144. Not pushed, same reason.
- 2026-12-14 19:36 · RS-25 oxidizer heat exchanger: a coil inside each engine's hot-gas manifold on the oxidizer side
  (NTRS 19950017018, 19920066434; size schematic) · 144 → 145. About copy: 4.6 MB. Not pushed, same reason (astro
  check 0 errors, build OK, GLB ids match the 145 cards, placement checked in a Blender render).
- 2026-12-14 19:43 · RS-25 POGO accumulator beside each oxidizer turbopump, with a stub to its inlet (Wikipedia RS-25,
  citing Rocketdyne's SSME orientation; size schematic); heat exchanger card now says where its gas goes (LOX tank
  pressurisation and the accumulator) · 145 → 146. Not pushed, same reason (astro check 0 errors, build OK, GLB ids
  match the 146 cards, placement checked in a Blender render).
- 2026-12-14 19:49 · ESM solar array drive mechanisms, one at each folded wing's root (ESA power page; place and size
  schematic) · 146 → 147. Not pushed, same reason (astro check 0 errors, build OK, GLB ids match the 147 cards,
  placement checked in a Blender render).
- 2026-12-14 19:55 · ESM power electronics: the PCDU (power interface to the crew module adapter) and the solar array
  drive electronics, as two boxes above the tanks (ESA power page, NASA ESM page; schematic) · 147 → 148. Not pushed,
  same reason (astro check 0 errors, build OK, GLB ids match the 148 cards, placement checked in a Blender render).
- 2026-12-14 20:02 · Orion parachute mortars: a tube with its breech round each drogue and pilot pack (NASA crew module
  page; count and size not published, schematic) · 148 → 149. Not pushed, same reason (astro check 0 errors, build
  OK, GLB ids match the 149 cards, placement checked in a Blender render).
- 2026-12-14 20:03 · Session ends (19:07-20:03): LAS hatch with the side hatch and seats turned to it, booster avionics,
  RS-25 oxidizer heat exchanger and POGO accumulator, ESM solar array drives and power electronics, parachute mortars;
  crew module adapter queued · 142 → 149. Seven commits not pushed: barp-preview start was declined and nothing
  answers on port 4330, so the browser check could not run. Next session: verify all seven new parts by hash (x-ray,
  hide, Spanish, console), then push.
- 2026-12-14 21:10 · Last session of the loop (21:07): astro check 0 errors and build OK on the nine unpushed commits
  (f473b5b..a6b684a), but barp-preview start was declined again and nothing answers on port 4330, so no browser check,
  no push and no closing screenshot (cdpshot needs the same server). No new parts started: nothing could be verified or
  shipped. Left for the user: open /tornillo/ on the preview, check las-hatch, booster avionics, the RS-25 heat
  exchanger and POGO accumulator, ESM solar array drives and power electronics and the parachute mortars by hash, then
  push; recapture src/assets/tornillo-screenshot.jpg in x-ray with orion-cm selected and replace the index.astro alt
  text and comment, which still describe the removed pull-apart.
- 2026-12-14 21:10 · Loop summary (13 Dec 21:40 to 14 Dec 21:10): 50 → 149 parts. RS-25 split into 17 parts each with
  turbopump internals, injector, chamber liner and nozzle tubes; boattail, thrust structure, TVC, CAPUs, helium bottles;
  tank barrels, domes, joining rings, feedlines, manifolds, prevalves; core avionics; booster grain, insulation,
  igniter, nozzle, TVC hydraulics, attachments, separation hardware and avionics; LVSA, OSA and CubeSats; onboard
  cameras; ESM engines, thrusters, tanks, consumables, radiators, structure, solar wings and drives, power electronics;
  crew module parachutes and mortars, RCS, windows, hatches, seats, uprighting system, pressure vessel, Avcoat blocks and
  tiles, forward bay cover; LAS motors and nozzles. Open: scale pass, baffles, engine positions, ICPS interior, crew
  module adapter, photogrammetric markings. 142 → 149 still unpushed at the end.
- 2026-12-14 17:38 · Viewer (user's request): pull-apart removed with its offsets and slider; zoom heads for the pointer,
  gets within 5 cm and moves faster, with the near plane following the zoom. Cut, x-ray and reset view checked unchanged.
  Loop prompt and the rules above updated: no offsets, verify with Hide, Cut and X-ray, closing screenshot in x-ray.

## Sources

- NASA/P&W, HGM air flow tests for the HEX vane (HEX vane at the oxidizer bowl inlet turns HPOTP turbine exhaust onto the GOX HEX coil): https://ntrs.nasa.gov/citations/19950017018
- NASA MSFC, SSME GOX control valve model (the GCV controls the GOX that pressurises the POGO accumulator): https://ntrs.nasa.gov/citations/19920066434

- NASA, European Service Module (crew module adapter: electronics and umbilical connector; spacecraft adapter; three SAJ panels round a 17 ft housing): https://www.nasa.gov/reference/european-service-module/

- NASA 3D Resources, SLS Block 1 model: https://github.com/nasa/NASA-3D-Resources
- NASA SLS core stage fact sheet: https://www.nasa.gov/wp-content/uploads/2020/02/sls_core_stage_fact_sheet_04262021_508.pdf
- NASA LVSA: https://nasa.gov/reference/space-launch-system-launch-vehicle-stage-adapter-lvsa
- NASA ICPS: https://www.nasa.gov/reference/space-launch-system-interim-cryogenic-propulsion-stage-icps/
- NASA Launch Abort System: https://www.nasa.gov/reference/launch-abort-system/
- RS-25 (Wikipedia; POGO accumulator before the HPOTP, He and GOX charge, baffles; HEX gas split to LOX tank pressurisation and POGO): https://en.wikipedia.org/wiki/RS-25
- SLS core stage (Wikipedia): https://en.wikipedia.org/wiki/Space_Launch_System_core_stage
- NASA SLS core stage reference: https://www.nasa.gov/reference/space-launch-system-core-stage
- NASA, SLS base aerothermal environments (P50 cork, engine-mounted heat shield): https://ntrs.nasa.gov/api/citations/20230017528/downloads/Mehta_AR01_SLS_Base_Aerothermal_SCITECH_2024_Final.pdf
- NASA, first LH2 tank barrel (22 ft, Al 2219): https://www.nasa.gov/centers-and-facilities/marshall/first-liquid-hydrogen-tank-barrel-segment-for-the-sls-core-stage-completed-at-michoud/
- NASA SLS solid rocket booster (more than 75 % of liftoff thrust; forward skirt houses the booster avionics, aft skirt the TVC): https://www.nasa.gov/reference/space-launch-system-solid-rocket-booster/
- NASA SLS avionics (three flight computers, redundant INU; booster avionics hold 80 % of control authority for 2 min): https://www.nasa.gov/reference/sls-avionics
- NASA SLS avionics fact sheet (Dec 2025): https://www.nasa.gov/wp-content/uploads/2026/03/sls-5634-sls-avionics-fact-sheet-dec2025-508.pdf
- NASA, core stage avionics Green Run (flight computers in the forward skirt, more in intertank and engine section): https://www.nasa.gov/humans-in-space/nasa-checks-out-sls-core-stage-avionics-for-artemis-i-mission/
- NASA SLS core stage, flight computers and much of the avionics: https://www.nasa.gov/reference/space-launch-system-core-stage
- NASA, RSRMV QM-1 static test (12-fin star, PBI-NBR insulation and inhibitors, propellant, igniter, ISC units, nozzle): https://ntrs.nasa.gov/citations/20150016520
- NASA SLS solid rocket booster fact sheet (Jul 2024; six tons a second, forward segment with igniter): https://www.nasa.gov/wp-content/uploads/2024/07/sls-4904-sls-solid-rocket-booster-fact-sheet-jul2024-508.pdf
- NASA SLS booster fact sheet (2022; flight computers command the igniter at the top of each booster): https://www.nasa.gov/sites/default/files/atoms/files/0080_sls_solid_rocket_booster_fact_sheet_final_02092022.pdf
- Planetary Society, interview with an SLS booster engineer (ignition chain, fins and thrust tail-off): https://www.planetary.org/articles/20150310-sls-booster-engineer-interview
- NASA, Shuttle SRB TVC (two hydraulic power units on each aft skirt): https://ntrs.nasa.gov/api/citations/19810002597/downloads/19810002597.pdf
- NASA, SLS booster separation (four frangible bolts per booster: forward ball joint and three aft struts; 16 BSMs; diagonal strut clearance): https://ntrs.nasa.gov/citations/20240016417
- NASASpaceflight, core/booster mate (boosters lift the core through the intertank thrust beam): https://www.nasaspaceflight.com/2021/06/core-mate-prelaunch-checks-artemis-1/
- NASA ICPS fact sheet (45 ft, 5.1 m, lengthened LH2 tank, hydrazine bottles, restart valve): https://www.nasa.gov/wp-content/uploads/2021/11/icps_fact_sheet_11172021.pdf
- IAC-18, carbon-carbon nozzle extension for RL10 (three cones, ~100 in long, 84 in exit, Sepcarb): https://iafastro.directory/iac/archive/browse/IAC-18/C4/3/43630/
- AIAA vehicle guide, Delta (isogrid LH2 tank, monocoque LOX tank): https://aiaa.org/vehicle-guide/vehicles/delta/vehicle-design
- Delta Cryogenic Second Stage (Wikipedia; 3.2 m LOX tank, RL10B-2 465.5 s): https://en.wikipedia.org/wiki/Delta_Cryogenic_Second_Stage
- NASA LVSA fact sheet (Dec 2025; frangible joint at the top, ~500 s, Teledyne Brown): https://www.nasa.gov/wp-content/uploads/2026/02/sls-5641-sls-lvsa-fact-sheet-dec2025-508.pdf
- NASA SLS secondary payloads (17 slots, avionics unit slot, brackets, vibration mitigation): https://www.nasa.gov/reference/sls-space-launch-system-secondary-payloads
- NASA blog, all Artemis I secondary payloads installed (five-foot OSA, BioSentinel last): https://www.nasa.gov/blogs/missions/2021/10/04/all-artemis-i-secondary-payloads-installed-in-rockets-orion-stage-adapter
- NASA, Artemis I CubeSat results (4-8 h deployment, 1,000 lb limit): https://ntrs.nasa.gov/api/citations/20230008495/downloads/Artemis%20I%20CubeSat%20Results%20and%20Future%20Options%20Conference%20Paper%202023_20230606.docx
- ESA, European Service Module (Airbus, 4 m long, 19 m span): https://www.esa.int/Science_Exploration/Human_and_Robotic_Exploration/Orion/European_Service_Module
- ESA, ESM power (4 wings x 3 panels, 2130 x 1920 mm, 7375 mm, 11.2 kW, 120 V; two-axis SADM, SADE, PCDU): https://www.esa.int/articles/about-us/directorates/human-and-robotic-exploration/moon/artemis/european-service-module-power
- ESA, ESM propulsion (OMS-E, 8 x 490 N R-4D-11, 24 x 220 N in 6 pods, 4 x 2000 L tanks at 25 bar, 1,154 x 2,542 mm; two high-pressure helium tanks): https://www.esa.int/Science_Exploration/Human_and_Robotic_Exploration/Orion/European_Service_Module_Propulsion
- NASA, Orion fun facts (11 parachutes and their diameters): https://www.nasa.gov/reference/orion-fun-facts/
- NASA, Orion crew module (12 RCS thrusters, windows and hatch in the cone, docking tunnel): https://www.nasa.gov/reference/crew-module/
- NASA, Orion's parachutes covered (forward bay cover jettisoned at about 23,000 ft): https://www.nasa.gov/image-article/hardware-has-orions-parachutes-covered-artemis-i-mission/
- NASA, SLS core stage TVC overview (4 hydraulic systems, CAPU, Type III actuators): https://ntrs.nasa.gov/citations/20230001023
- NASA, Orion crew systems (four adjustable seats, commander and pilot left of the hatch, 90-degree knees, foot pans, 6 in slide): https://www.nasa.gov/reference/crew-systems/
- NASA, Orion windows (four cone windows, three panes, acrylic inner pane): https://www.nasa.gov/missions/artemis/orion/orion-windows-provide-new-outlook-for-spacecrafts-future/
- NASA, A window to space (docking hatch window: glass, acrylic and a redundant pane): https://www.nasa.gov/missions/artemis/orion/a-window-to-space/
- Superalloys 1991, SSME alloy 718 parts (nozzle: 1,080 A-286 tapered tubes brazed to an alloy 718 jacket): https://www.tms.org/Superalloys/10.7449/1991/Superalloys_1991_749_760.pdf
- NASA, piece by piece: building the SLS core stage (LH2 tank more than 130 ft tall): https://www.nasa.gov/exploration/systems/sls/piece-by-piece-building-sls-core-stage
- NASA, SSME design and operational experience (fuel preburner injector: 264 concentric elements, three baffles, its own ASI): https://ntrs.nasa.gov/citations/19850008631
- NASA MSFC, low-loss injector study (OPB and FPB coaxial elements, 3 radial baffles per preburner; main injector 1 circular and 5 radial baffles; chamber 17.74 in): https://ntrs.nasa.gov/citations/19840011401
- US patent 6,189,315 (gives the LOX preburner 120 injector elements; not confirmed by NASA): https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/6189315
- NASA SLS Reference Guide, Artemis II (Dec 2025; heights of every core section, barrel sizes, 212 ft to the exit plane, RS-25 about 14 ft): https://www.nasa.gov/wp-content/uploads/2025/12/sls-5558-artemis-ii-sls-reference-guide.pdf
- NASA SLS Reference Guide 2022, Artemis I (section heights, eight onboard cameras with tilt and pan, markings, ICPS changes): https://www.nasa.gov/wp-content/uploads/2022/03/sls-reference-guide-2022-v2-508-0.pdf
- ESA, ESM air and water (four water tanks 240 L, Thales Alenia; one N2 tank 30 kg, three O2 tanks 90 kg, Vivace): https://www.esa.int/Science_Exploration/Human_and_Robotic_Exploration/Orion/European_Service_Module_Air_and_water
- ESA Moon media kit (six radiators outside the ESM, hydrofluoroether coolant, helium tanks push the fuel): https://esamultimedia.esa.int/docs/HRE/Moon_Media_Kit.pdf
- NASA/Airbus 2014, MPCV ESM (two independent thermal loops, tank bulkhead; older design: six water tanks, four gas tanks at 275 bar): https://ntrs.nasa.gov/api/citations/20140008543/downloads/20140008543.pdf
- NASA, tests ensure Orion is upright after splashdown (five airbags on top of the capsule, works with one failed): https://www.nasa.gov/missions/artemis/orion/tests-ensure-orion-spacecraft-is-upright-after-splashdown/
- NASA SLS Reference Guide 2022, industry partners (ARDE: Orion nitrox tank, five helium COPVs for the flotation system): https://www.nasa.gov/wp-content/uploads/2022/03/sls-reference-guide-2022-v2-508-0.pdf
- NASA, SLS intertank (eight panels joined by 7,500 bolts; walls too thick to weld): https://www.nasa.gov/image-article/sls-intertank/
- ULA, Delta IV Launch Services User's Guide (June 2013; DCSS pressurization, settling thrusters, 4,500 psi helium COPVs, 5 m LOX tank 0.5 m longer): https://www.ulalaunch.com/docs/default-source/rockets/delta-iv-user's-guide.pdf
- NASA, Orion crew module (mortar-deployed drogues and pilots, GD-OTS mortars; 1,300 AETB-8 back shell tiles 8 x 8 in, seven friction-stir welds, 186 Avcoat blocks machined at Kennedy, pressure vessel elements by AMRO and Ingersoll, forward bay cover, three hatches): https://www.nasa.gov/reference/crew-module/
- NASA, Orion by the Numbers (2026; module heights and masses, 15,000 solar cells, fairings 454 kg): https://www.nasa.gov/wp-content/uploads/2026/01/orion-by-the-numbers-2026b.pdf
- 3DHOP, sections example (per-axis plane, slider across the scene, flip, plane and border): https://3dhop.net/examples.php?id=3.5
- BioDigital, cross-section rendering (clip in the shader, back-face caps, stencil caps): https://shrekshao.github.io/2016/08/27/BioDigital-Intern-Review-3-Cross-Section
