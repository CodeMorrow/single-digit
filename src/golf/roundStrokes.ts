// Strokes and net for one round, from what was copied onto it at tee off. Pure.
import type { HoleScore } from "./score";
import { courseHandicap, stablefordPoints, strokesOn, validStrokeIndexes } from "./whs";

type Snapshot = {
  handicap_index: number | null;
  rating: number | null;
  slope: number | null;
  pars: string | null;
  stroke_indexes: string | null;
};

/**
 * `indexes` is each hole's stroke index in play order, as typed. `handicap` (the course handicap) and `strokes` (per
 * hole) are null without an index, rating, slope, 18 pars and stroke indexes 1–18.
 */
export function roundStrokes(round: Snapshot) {
  const { handicap_index: index, rating, slope } = round;
  const pars: (number | null)[] = JSON.parse(round.pars ?? "[]");
  const indexes: (number | null)[] = JSON.parse(round.stroke_indexes ?? "[]");
  const none = { indexes, handicap: null, strokes: null };
  if (index === null || rating === null || slope === null) return none;
  if (pars.length !== 18 || !pars.every((p) => p !== null) || !validStrokeIndexes(indexes)) return none;
  const handicap = courseHandicap(index, slope, rating, pars.reduce<number>((a, p) => a + p!, 0));
  return { indexes, handicap, strokes: indexes.map((i) => strokesOn(handicap, i!)) };
}

/** Stableford points for a hole; null when it isn't scored, or has no par or strokes. */
export const holePoints = ({ score, par }: HoleScore, strokes: number | undefined): number | null =>
  score === null || par === null || strokes === undefined ? null : stablefordPoints(score, par, strokes);

/** Net score and points over the `holes` that are scored and have strokes. `strokes` lines up with `card`. */
export function netTotals(card: HoleScore[], strokes: number[]) {
  const sum = { net: 0, points: 0, holes: 0 };
  card.forEach((h, i) => {
    const points = holePoints(h, strokes[i]);
    if (points === null) return;
    sum.net += h.score! - strokes[i];
    sum.points += points;
    sum.holes += 1;
  });
  return sum;
}

const plural = (n: number) => `${n} ${n === 1 ? "stroke" : "strokes"}`;

/** "1 stroke", "no stroke"; a plus golfer gives strokes back. */
export const holeStrokesText = (n: number) => (n === 0 ? "no stroke" : n > 0 ? plural(n) : `give back ${plural(-n)}`);

/** The scorecard's "you got 9 strokes". */
export const roundStrokesText = (handicap: number) =>
  handicap < 0 ? `you gave back ${plural(-handicap)}` : `you got ${plural(handicap)}`;

/** Next to the hole number on the card: a dot per stroke received, a plus per stroke given back. */
export const strokeDots = (n: number) => (n < 0 ? "+".repeat(-n) : "•".repeat(n));
