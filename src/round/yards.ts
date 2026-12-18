// What the Round screen shows for one GPS fix. Pure: the screen only formats it.

import {
  distanceToPolygonM,
  distanceYd,
  type Feature,
  greenFCB,
  type HazardOnLine,
  hazardsAlong,
  type LonLat,
  pinPoint,
  pointInPolygon,
  type Polygon,
} from '../geo/geo';

/** A measured point on the map: yards from you and to the pin, each when known. */
export const pointYards = (point: LonLat, you?: LonLat, pin?: LonLat) => ({
  fromYou: you && Math.round(distanceYd(you, point)),
  toPin: pin && Math.round(distanceYd(point, pin)),
});

export type Fix = {
  at: LonLat;
  /** Horizontal accuracy in metres as the phone reports it; null or negative = unknown. */
  accuracyM: number | null;
  /** When the fix was taken, ms since epoch. */
  time: number;
};

export type FcbPin = 'front' | 'center' | 'back';
/** Today's pin: picked as front/center/back, or a point tapped on the map. */
export type Pin = FcbPin | LonLat;

export type RoundYards =
  | { kind: 'noFix' }
  | { kind: 'away'; miles: number }
  | { kind: 'notMapped' }
  | {
      kind: 'yards';
      front?: number;
      center: number;
      back?: number;
      /** The big number: front, center or back as picked (center on the green), or the distance to a tapped pin, on the green too. */
      toPin: number;
      onGreen: boolean;
      /** Set when the fix is weak: show the ± banner with this many yards (undefined when unknown). */
      weak?: { plusMinusYd?: number };
      /** No fresh fix: show the yards muted. */
      stale: boolean;
    };

/** Claude's numbers, to check on the course. */
export const WEAK_ACCURACY_M = 12;
export const STALE_MS = 10_000;
export const AWAY_M = 1609.344; // 1 mile

const yd = (m: number) => Math.round(m / 0.9144);
const usable = (poly: Polygon) => (poly[0]?.length ?? 0) >= 3;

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
  if (!fix || !Number.isFinite(fix.at[0]) || !Number.isFinite(fix.at[1])) return { kind: 'noFix' };
  // no usable outline means nothing to be away from: never away (parseCourse always gives one)
  const rings = outline.filter(usable);
  const outsideM = rings.length ? Math.min(...rings.map((poly) => distanceToPolygonM(fix.at, poly))) : 0;
  if (outsideM > AWAY_M) return { kind: 'away', miles: Math.round((outsideM / AWAY_M) * 10) / 10 };
  if (!green || !usable(green)) return { kind: 'notMapped' };

  const r = greenFCB(fix.at, green);
  const onGreen = r.front === undefined;
  const front = r.front === undefined ? undefined : Math.round(r.front);
  const back = r.back === undefined ? undefined : Math.round(r.back);
  const center = Math.round(r.center);
  const toPin = Array.isArray(pin)
    ? Math.round(distanceYd(fix.at, pin))
    : onGreen
      ? center
      : pin === 'front'
        ? front!
        : pin === 'back'
          ? back!
          : center;

  const known = fix.accuracyM !== null && Number.isFinite(fix.accuracyM) && fix.accuracyM >= 0;
  const age = now - fix.time;
  const weak = !precise || !known || fix.accuracyM! > WEAK_ACCURACY_M;
  return {
    kind: 'yards',
    front,
    center,
    back,
    toPin,
    onGreen,
    ...(weak ? { weak: { plusMinusYd: known ? yd(fix.accuracyM!) : undefined } } : {}),
    // a fix stamped a little in the future is clock skew, not old; a missing time is stale
    stale: !Number.isFinite(age) || age > STALE_MS,
  };
}

/**
 * Bunkers and water along your line to today's pin, nearest reach first (see hazardsAlong).
 * The pin point: a point pin as stored; front/center/back on your line through the green (pinPoint).
 * None on the green.
 */
export function hazardsInPlay(
  you: LonLat,
  green: Polygon,
  pin: Pin,
  course: { bunkers: Feature[]; water: Feature[] },
): HazardOnLine[] {
  if (pointInPolygon(you, green)) return [];
  const pinAt = Array.isArray(pin) ? pin : pinPoint(you, green, pin);
  return hazardsAlong(you, pinAt, [
    ...course.bunkers.map((f) => ({ id: f.id, kind: 'bunker' as const, poly: f.poly })),
    ...course.water.map((f) => ({ id: f.id, kind: 'water' as const, poly: f.poly })),
  ]);
}

/** "Bunker right · reach 138 · carry 152", or "Water in the way · …" when your line crosses it. */
export const hazardText = (h: HazardOnLine) =>
  `${h.kind === 'water' ? 'Water' : 'Bunker'} ${h.inTheWay ? 'in the way' : h.side}` +
  ` · reach ${Math.round(h.reachYd)} · carry ${Math.round(h.carryYd)}`;

/** What VoiceOver reads for hazardText: words for the dots and the units. */
export const hazardLabel = (h: HazardOnLine) =>
  `${h.kind === 'water' ? 'Water' : 'Bunker'} ${h.inTheWay ? 'in the way' : `on the ${h.side}`},` +
  ` reach ${Math.round(h.reachYd)} yards, carry ${Math.round(h.carryYd)} yards`;
