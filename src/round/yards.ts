// What the Round screen shows for one GPS fix. Pure: the screen only formats it.

import {
  distanceToPolygonM,
  distanceYd,
  type Fcb,
  type Feature,
  greenFCB,
  type HazardOnLine,
  hazardsAlong,
  heightAt,
  type HeightGrid,
  type LonLat,
  nextHoleAt,
  pinPoint,
  pointInPolygon,
  type Polygon,
} from '../geo/geo';
import { playsLikeText, playsLikeYd } from '../golf/playsLike';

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
      /** 'tap': the golfer's own tap is the green (no polygon), so center only, never on the green, and the tap is the pin. */
      source: 'polygon' | 'tap';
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
/** A green is either a mapped polygon or the golfer's tap (a single point). */
export const isTap = (green: Polygon | LonLat): green is LonLat => typeof green[0] === 'number';

/**
 * The hole's green: its mapped polygon; else the mapped green polygon that contains the golfer's tap;
 * else the tap alone; undefined when the hole has neither.
 */
export function holeGreen(greenId: string | undefined, greens: Feature[], tap?: LonLat): Polygon | LonLat | undefined {
  const mapped = greenId === undefined ? undefined : greens.find((g) => g.id === greenId)?.poly;
  if (mapped) return mapped;
  if (!tap) return undefined;
  return greens.find((g) => pointInPolygon(tap, g.poly))?.poly ?? tap;
}

/** How far a fix can be trusted: `weak` = rough or unknown accuracy, `stale` = old. */
export function fixQuality(fix: Fix, now: number, precise: boolean) {
  const known = fix.accuracyM !== null && Number.isFinite(fix.accuracyM) && fix.accuracyM >= 0;
  const age = now - fix.time;
  return {
    known,
    weak: !precise || !known || fix.accuracyM! > WEAK_ACCURACY_M,
    // a fix stamped a little in the future is clock skew, not old; a missing time is stale
    stale: !Number.isFinite(age) || age > STALE_MS,
  };
}

export function roundYards(args: {
  fix: Fix | null;
  now: number;
  /** iOS Precise Location on. Off, the phone reports a rough area, so the yards are weak. */
  precise: boolean;
  outline: Polygon[];
  /** The current hole's green (see holeGreen), or undefined when the hole isn't mapped. */
  green?: Polygon | LonLat;
  pin: Pin;
}): RoundYards {
  const { fix, now, precise, outline, green, pin } = args;
  if (!fix || !Number.isFinite(fix.at[0]) || !Number.isFinite(fix.at[1])) return { kind: 'noFix' };
  // no usable outline means nothing to be away from: never away (parseCourse always gives one)
  const rings = outline.filter(usable);
  const outsideM = rings.length ? Math.min(...rings.map((poly) => distanceToPolygonM(fix.at, poly))) : 0;
  if (outsideM > AWAY_M) return { kind: 'away', miles: Math.round((outsideM / AWAY_M) * 10) / 10 };
  if (!green || (isTap(green) ? !green.every(Number.isFinite) : !usable(green))) return { kind: 'notMapped' };

  const tap = isTap(green);
  const r: Fcb = tap ? { center: distanceYd(fix.at, green) } : greenFCB(fix.at, green);
  const onGreen = !tap && r.front === undefined;
  const front = r.front === undefined ? undefined : Math.round(r.front);
  const back = r.back === undefined ? undefined : Math.round(r.back);
  const center = Math.round(r.center);
  const toPin = tap
    ? center
    : Array.isArray(pin)
      ? Math.round(distanceYd(fix.at, pin))
      : onGreen
        ? center
        : pin === 'front'
          ? front!
          : pin === 'back'
            ? back!
            : center;

  const { known, weak, stale } = fixQuality(fix, now, precise);
  return {
    kind: 'yards',
    front,
    center,
    back,
    toPin,
    onGreen,
    source: tap ? 'tap' : 'polygon',
    ...(weak ? { weak: { plusMinusYd: known ? yd(fix.accuracyM!) : undefined } } : {}),
    stale,
  };
}

/** Today's pin as a point: the tap on a tap-only green; a point pin as stored; front/center/back on your line through the green (pinPoint). */
export const pinAt = (you: LonLat, green: Polygon | LonLat, pin: Pin): LonLat =>
  isTap(green) ? green : Array.isArray(pin) ? pin : pinPoint(you, green, pin);

/** Heights in feet at you and at today's pin (pinAt), from the hole's saved grid; null where it has none (no grid, off the strip, no green). */
export function heightsFt(you: LonLat, green: Polygon | LonLat | undefined, pin: Pin, grid?: HeightGrid) {
  const ft = (p: LonLat) => {
    const m = grid ? heightAt(grid, p) : null;
    return m === null ? null : m / 0.3048;
  };
  return { youFt: ft(you), pinFt: green ? ft(pinAt(you, green, pin)) : null };
}

/** The plays-like card: the big number plus the rise, and its line ("+4 uphill"). None on the green or without a height at both ends. */
export function playsLikeShown(y: RoundYards, h: { youFt: number | null; pinFt: number | null }) {
  if (y.kind !== 'yards' || y.onGreen || h.youFt === null || h.pinFt === null) return undefined;
  const rise = h.pinFt - h.youFt;
  return { yd: playsLikeYd(y.toPin, rise), text: playsLikeText(rise) };
}

/** The yards to pick a club for: plays-like, else plain yards to the pin. None on the green. */
export const clubTarget = (y: RoundYards | null, playsLike?: { yd: number }) =>
  y?.kind === 'yards' && !y.onGreen ? (playsLike?.yd ?? y.toPin) : undefined;

/**
 * Bunkers and water along your line to today's pin, nearest reach first (see hazardsAlong).
 * The pin point is pinAt.
 * None on a mapped green.
 */
export function hazardsInPlay(
  you: LonLat,
  green: Polygon | LonLat,
  pin: Pin,
  course: { bunkers: Feature[]; water: Feature[] },
): HazardOnLine[] {
  if (!isTap(green) && pointInPolygon(you, green)) return [];
  return hazardsAlong(you, pinAt(you, green, pin), [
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

/** No automatic hole change this long after the golfer picks a hole by hand (Claude's number). */
export const HAND_HOLD_MS = 120_000;

/** Whether the round screen may call nextHoleAt: not within HAND_HOLD_MS of a hand pick. No hand pick yet (or a restart): yes. */
export const canAutoChange = (now: number, lastHandAt?: number) => lastHandAt === undefined || now - lastHandAt >= HAND_HOLD_MS;

/**
 * The hole to change to on this fix, or undefined: good fixes only (yards shown, not weak, not stale), not within
 * HAND_HOLD_MS of a hand pick, not a second time from the hole an auto change already left (`autoFrom`), and only
 * when nextHoleAt moves you on.
 */
export function autoHoleTo(a: {
  at: LonLat;
  yards: RoundYards;
  holeNo: number;
  now: number;
  lastHandAt?: number;
  autoFrom?: number;
  features: { holes: Parameters<typeof nextHoleAt>[2]; tees: Feature[]; greens: Feature[] };
}): number | undefined {
  if (a.yards.kind !== 'yards' || a.yards.weak || a.yards.stale) return undefined;
  if (!canAutoChange(a.now, a.lastHandAt) || a.autoFrom === a.holeNo) return undefined;
  const to = nextHoleAt(a.at, a.holeNo, a.features.holes, a.features.tees, a.features.greens);
  return to === a.holeNo ? undefined : to;
}
