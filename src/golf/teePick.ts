// What the Course screen's tee list shows. Pure.
import { indexText } from "./indexText";
import { courseHandicap, suggestedTee, validStrokeIndexes } from "./whs";

/** Par per hole in play order: the tee set's typed par wins, else the map's; null = unknown. */
export const mergedPars = (teePars: (number | null)[], mapPars: (number | null)[]): (number | null)[] =>
  Array.from({ length: Math.max(teePars.length, mapPars.length) }, (_, i) => teePars[i] ?? mapPars[i] ?? null);

type Tee = { rating: number | null; slope: number | null; pars: (number | null)[]; strokeIndexes: (number | null)[] };

/**
 * The tee to tag and the tee to play: the golfer's choice, else the suggested one, else the first (longest).
 * One tee is nothing to choose between, so only two or more get a suggestion.
 */
export function pickTee<T extends { id: string; yards: number }>(tees: T[], driveYd: number | null, picked?: string) {
  const suggested = driveYd !== null && tees.length > 1 ? suggestedTee(tees, driveYd) : null;
  return { suggested, tee: tees.find((t) => t.id === picked) ?? suggested ?? tees[0] };
}

/** The "Your strokes today" line: the course handicap, or what is missing to work it out. */
export function strokesToday(tee: Tee, mapPars: (number | null)[], index: number | null): string {
  const pars = mergedPars(tee.pars, mapPars);
  if (pars.length !== 18) return "Needs an 18-hole card";
  if (tee.rating === null || tee.slope === null) return "Add rating and slope";
  if (!pars.every((p) => p !== null)) return "Add par for every hole";
  if (!validStrokeIndexes(tee.strokeIndexes)) return "Needs stroke indexes 1–18";
  if (index === null) return "Add your index on Play";
  const par = pars.reduce<number>((a, p) => a + p!, 0);
  const strokes = courseHandicap(index, tee.slope, tee.rating, par);
  // a plus golfer's negative handicap is written "+2", as on a scorecard
  if (strokes < 0) return `+${indexText(-strokes).replace(".0", "")}`;
  return strokes === 1 ? "1 stroke" : `${strokes} strokes`;
}
