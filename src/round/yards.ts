// What the Round screen shows for one GPS fix. Pure: the screen only formats it.

import { distanceToPolygonM, greenFCB, type LonLat, type Polygon } from '../geo/geo';

export type Fix = {
  at: LonLat;
  /** Horizontal accuracy in metres as the phone reports it; null or negative = unknown. */
  accuracyM: number | null;
  /** When the fix was taken, ms since epoch. */
  time: number;
};

export type Pin = 'front' | 'center' | 'back';

export type RoundYards =
  | { kind: 'noFix' }
  | { kind: 'away'; miles: number }
  | { kind: 'notMapped' }
  | {
      kind: 'yards';
      front?: number;
      center: number;
      back?: number;
      /** The big number: front, center or back as picked; center when you're on the green. */
      toPin: number;
      onGreen: boolean;
      /** Set when the fix is weak: show the ± banner with this many yards (undefined when unknown). */
      weak?: { plusMinusYd?: number };
      /** No fresh fix: show the yards muted. */
      stale: boolean;
    };

/** Claude's numbers, to check on the course (docs/architecture.md). */
export const WEAK_ACCURACY_M = 12;
export const STALE_MS = 10_000;
export const AWAY_M = 1609.344; // 1 mile

const yd = (m: number) => Math.round(m / 0.9144);

export function roundYards(args: {
  fix: Fix | null;
  now: number;
  /** iOS Precise Location on. Off, the phone reports a rough area, so the yards are weak. */
  precise: boolean;
  outline: Polygon[];
  /** The current hole's green, or undefined when the hole isn't mapped. */
  green?: Polygon;
  pin: Pin;
}): RoundYards {
  const { fix, now, precise, outline, green, pin } = args;
  if (!fix) return { kind: 'noFix' };
  const outsideM = outline.length ? Math.min(...outline.map((poly) => distanceToPolygonM(fix.at, poly))) : 0;
  if (outsideM > AWAY_M) return { kind: 'away', miles: Math.round((outsideM / AWAY_M) * 10) / 10 };
  if (!green) return { kind: 'notMapped' };

  const r = greenFCB(fix.at, green);
  const onGreen = r.front === undefined;
  const front = r.front === undefined ? undefined : Math.round(r.front);
  const back = r.back === undefined ? undefined : Math.round(r.back);
  const center = Math.round(r.center);
  const toPin = onGreen ? center : pin === 'front' ? front! : pin === 'back' ? back! : center;

  const known = fix.accuracyM !== null && fix.accuracyM >= 0;
  const weak = !precise || !known || fix.accuracyM! > WEAK_ACCURACY_M;
  return {
    kind: 'yards',
    front,
    center,
    back,
    toPin,
    onGreen,
    ...(weak ? { weak: { plusMinusYd: known ? yd(fix.accuracyM!) : undefined } } : {}),
    stale: now - fix.time > STALE_MS,
  };
}
