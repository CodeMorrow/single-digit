// World Handicap System math (Rules of Handicapping) for 18-hole rounds, plus the tee suggestion. Pure; no React Native imports.

// Rounds halves upward (also for minus numbers), ignoring float noise like 9.4999999999; `+ 0` turns -0 into 0.
const round = (n: number, places = 0) => Math.round(Number((n * 10 ** places).toFixed(6))) / 10 ** places + 0;

/** Minus for a plus handicap. */
export const courseHandicap = (index: number, slope: number, rating: number, par: number) =>
  round((index * slope) / 113 + (rating - par));

/** Net needs the 18 stroke indexes to be 1…18, each once. */
export function validStrokeIndexes(indexes: (number | null)[]): boolean {
  return indexes.length === 18 && indexes.every((_, i) => indexes.includes(i + 1));
}

/** Strokes received on a hole; a plus handicap gives them back (minus), from index 18 down. */
export function strokesOn(handicap: number, strokeIndex: number): number {
  const rest = ((handicap % 18) + 18) % 18;
  return Math.floor(handicap / 18) + (strokeIndex <= rest ? 1 : 0);
}

export const stablefordPoints = (score: number, par: number, strokes: number) => Math.max(0, 2 + par + strokes - score);

/** `strokes` is null before there is an index, which caps the hole at par + 5 instead of net double bogey. */
export type DiffHole = { par: number | null; score: number | null; strokes: number | null };

/** Score differential to one decimal; null unless all 18 holes have a score and a par. */
export function differential(holes: DiffHole[], rating: number, slope: number): number | null {
  if (holes.length !== 18) return null;
  let gross = 0;
  for (const { par, score, strokes } of holes) {
    if (par === null || score === null) return null;
    gross += Math.min(score, par + (strokes === null ? 5 : 2 + strokes));
  }
  return round((113 / slope) * (gross - rating), 1);
}

// Rule 5.2a: [from this many differentials, average this many of the lowest, then adjust].
const TABLE = [
  [20, 8, 0], [19, 7, 0], [17, 6, 0], [15, 5, 0], [12, 4, 0], [9, 3, 0],
  [7, 2, 0], [6, 2, -1], [5, 1, 0], [4, 1, -1], [3, 1, -2],
];

/** The unofficial index from differentials, newest first (only the latest 20 count); null under 3, at most 54.0 (5.3). */
export function estimateIndex(differentials: number[]): number | null {
  const latest = differentials.slice(0, 20);
  const row = TABLE.find(([from]) => latest.length >= from);
  if (!row) return null;
  const [, count, adjust] = row;
  const lowest = [...latest].sort((a, b) => a - b).slice(0, count);
  return Math.min(54, round(lowest.reduce((a, b) => a + b, 0) / count + adjust, 1));
}

/** The tee whose total yards is closest to drive × 28; the first wins a tie. */
export function suggestedTee<T extends { yards: number }>(tees: T[], driveYd: number): T | null {
  const off = (t: T) => Math.abs(t.yards - driveYd * 28);
  return tees.reduce<T | null>((best, t) => (best === null || off(t) < off(best) ? t : best), null);
}
