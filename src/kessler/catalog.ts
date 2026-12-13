// Decodes public/kessler/catalog.bin.gz (see scripts/kessler/build-catalog.mjs).
import { fromGp, type MeanOrbit } from './orbits.ts';

export const GROUPS = ['working', 'starlink', 'dead', 'rocket', 'debris', 'unknown'] as const;
export type Group = (typeof GROUPS)[number];

export interface Catalog {
  t0: number; // ms: when the orbits were downloaded
  count: number;
  orbits: MeanOrbit[];
  norad: Uint32Array;
  group: Uint8Array; // index into GROUPS
  names: string[];
}

export function decodeCatalog(bytes: Uint8Array): Catalog {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0, true), t0 = view.getFloat64(8, true);
  const column = (k: number) => new Float32Array(bytes.buffer.slice(bytes.byteOffset + 16 + k * count * 4, bytes.byteOffset + 16 + (k + 1) * count * 4));
  const [n, e, i, raan, argp, m, epochMin, ndot] = Array.from({ length: 8 }, (_, k) => column(k));
  let at = 16 + 8 * count * 4;
  const norad = new Uint32Array(bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + at + count * 4));
  at += count * 4;
  const group = bytes.slice(at, at + count);
  at += count;
  const names = new TextDecoder().decode(bytes.subarray(at)).split('\n');
  const orbits = Array.from({ length: count }, (_, k) => fromGp({
    epochMs: t0 + epochMin[k] * 60000, meanMotion: n[k], eccentricity: e[k], inclination: i[k],
    raan: raan[k], argPerigee: argp[k], meanAnomaly: m[k], ndot: ndot[k],
  }));
  return { t0, count, orbits, norad, group, names };
}
