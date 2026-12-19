// Runs the whole flight in the background (about a second) and posts compact tracks to the page.
// Positions stay in ECI metres; the page maps them to its scene.

import { simulateAscent } from './ascent.ts';
import { simulateMission, DEFAULT_MISSION } from './upper.ts';
import { simulateEntry, DEFAULT_ENTRY, EI_UTC } from './reentry.ts';
import { STAGES, payloadToTli, liftoffThrustToWeight, stageFrom, RS25_THRUST_TO_WEIGHT, type StageDesign } from './lab.ts';
import { altitude, elements } from './frames.ts';
import { moonPosition, moonVelocity } from './ephem.ts';
import { julian } from './frames.ts';
import { norm, sub } from './vec.ts';

export interface TrackPoint {
  t: number; // s since that phase's epoch (liftoff, or entry interface for the entry)
  p: [number, number, number]; // ECI, m
  alt: number; // m
  speed: number; // m/s
  a?: number; // g
  q?: number; // Pa (ascent), W/m² (entry)
  mass?: number;
  temp?: number; // °C
  moon?: number; // distance to the Moon, m
  moonSpeed?: number; // speed relative to the Moon, m/s
  apogee?: number;
  perigee?: number;
}

export interface FlightData {
  liftoff: number; // ms epoch
  entryEpoch: number; // ms epoch
  ascent: TrackPoint[];
  orbit: TrackPoint[];
  coast: TrackPoint[];
  entry: TrackPoint[];
  events: Record<string, number>; // s after liftoff (or after EI for entry events)
  numbers: Record<string, number>;
  lab: { key: string; payload: number; tli: number; tw: number }[];
  tw: { withBoosters: number; coreOnly: number; rs25: number };
}

function run(): FlightData {
  const liftoff = DEFAULT_MISSION.ascent.liftoff.getTime();
  const asc = simulateAscent(DEFAULT_MISSION.ascent);
  const mis = simulateMission(DEFAULT_MISSION, asc);
  const ent = simulateEntry(DEFAULT_ENTRY);
  const jd0 = julian(DEFAULT_MISSION.ascent.liftoff);

  const ascent: TrackPoint[] = asc.samples.map((s) => ({ t: s.t, p: s.r, alt: Math.max(0, s.alt), speed: s.speedRel, a: s.accel, q: s.q, mass: s.mass }));
  const after = (from: number, to: number) =>
    mis.path
      .filter((x) => x.t > from && x.t <= to)
      .map((x) => {
        const el = elements(x.r, x.v);
        const jd = jd0 + x.t / 86400;
        return { t: x.t, p: x.r, alt: altitude(x.r), speed: norm(x.v), moon: norm(sub(x.r, moonPosition(jd))), moonSpeed: norm(sub(x.v, moonVelocity(jd))), apogee: el.apogee, perigee: el.perigee };
      });
  const tliEnd = mis.tli.end;
  const orbit = after(asc.final.t - 1, tliEnd);
  const coast = after(tliEnd, (mis.flyby?.t ?? tliEnd) + 6 * 3600);
  const entry: TrackPoint[] = ent.samples.map((s) => ({ t: s.t, p: s.r, alt: Math.max(0, s.alt), speed: s.speed, a: s.g, q: s.q, temp: s.q > 0 ? s.temp - 273.15 : undefined }));

  const ev = Object.fromEntries(asc.events.map((e) => [e.key, e.t]));
  const m = asc.meco!;
  const lab = STAGES.map((s) => {
    const r = payloadToTli(s);
    return { key: s.key, payload: r.payload, tli: r.tliDuration, tw: r.thrustToWeight };
  });
  const tw = liftoffThrustToWeight();
  return {
    liftoff,
    entryEpoch: EI_UTC.getTime(),
    ascent,
    orbit,
    coast,
    entry,
    events: {
      ...ev,
      prmStart: mis.prm.start,
      prmEnd: mis.prm.end,
      tliStart: mis.tli.start,
      tliEnd,
      flyby: mis.flyby?.t ?? NaN,
      skipDip: ent.firstDip.t,
      skipApex: ent.skipApex?.t ?? NaN,
      drogue: ent.drogue?.t ?? NaN,
      main: ent.main?.t ?? NaN,
      splash: ent.splash?.t ?? NaN,
    },
    numbers: {
      mecoT: m.t,
      mecoSpeed: m.speedRel,
      mecoAlt: m.alt,
      apogee: m.apogee,
      perigee: m.perigee,
      incl: m.inclination,
      peakG: asc.peakAccel,
      maxQ: asc.maxQ.q,
      maxQT: asc.maxQ.t,
      prmDur: mis.prm.end - mis.prm.start,
      prmPerigee: mis.prm.perigee,
      tliDur: mis.tli.end - mis.tli.start,
      tliSpeed: mis.tli.speed,
      tliShift: DEFAULT_MISSION.tliShift ?? 0,
      flybyAlt: mis.flyby?.altitude ?? NaN,
      flybyT: mis.flyby?.t ?? NaN,
      icpsLeft: mis.icpsPropLeft,
      azimuth: DEFAULT_MISSION.ascent.azimuth,
      entryPeakG: ent.peakG.g,
      entryPeakTemp: ent.peakHeat.temp - 273.15,
      entryPeakHeat: ent.peakHeat.q,
      skipDipAlt: ent.firstDip.alt,
      skipApexAlt: ent.skipApex?.alt ?? NaN,
      drogueSpeed: ent.drogue?.speed ?? NaN,
      splashSpeed: ent.splash?.speed ?? NaN,
      splashT: ent.splash?.t ?? NaN,
    },
    lab,
    tw: { withBoosters: tw.withBoosters, coreOnly: tw.coreOnly, rs25: RS25_THRUST_TO_WEIGHT },
  };
}

self.onmessage = (ev: MessageEvent<{ type?: string; id?: number; design?: StageDesign }>) => {
  try {
    if (ev.data?.type === 'lab' && ev.data.design) {
      // One stage from the lab's sliders: the same bisection as the presets.
      const r = payloadToTli(stageFrom(ev.data.design));
      (self as unknown as Worker).postMessage({ type: 'lab', id: ev.data.id, payload: r.payload, tli: r.tliDuration, tw: r.thrustToWeight, dry: r.stage.dry });
      return;
    }
    (self as unknown as Worker).postMessage({ ok: true, data: run() });
  } catch (e) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(e) });
  }
};
