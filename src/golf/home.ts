// What the home screen works out from the saved data. Pure.
import type { HoleScore, Total } from "./score";
import { toParText } from "./score";

/** The top card's course: the latest one played that is still saved, else the first saved. Rounds are newest first. */
export function heroCourse<C extends { id: string }, R extends { course_ref_id: string }>(courses: C[], rounds: R[]) {
  const last = rounds.find((r) => courses.some((c) => c.id === r.course_ref_id));
  return { course: courses.find((c) => c.id === last?.course_ref_id) ?? courses[0], last };
}

/** Single digits is an index under 10. */
export const singleDigitsText = (index: number) =>
  index < 10 ? "You're in single digits" : `${(index - 9.9).toFixed(1)} to single digits`;

/** The nine to show during a round: the current hole's, or the one before until that one has a score. Null with no scores. */
export function nineSoFar<H extends HoleScore>(card: H[], currentHole: number): { first: number; holes: H[] } | null {
  let first = Math.floor((currentHole - 1) / 9) * 9;
  const nine = () => card.slice(first, first + 9);
  if (first > 0 && !nine().some((h) => h.score !== null)) first -= 9;
  return nine().some((h) => h.score !== null) ? { first, holes: nine() } : null;
}

export const holesText = (n: number) => (n === 1 ? "1 hole" : `${n} holes`);

/** "+4", or "+4 on 8" when only some scored holes have a par; null when none has. */
export const toParOn = ({ toPar, parHoles, holes }: Total) =>
  toPar === null ? null : parHoles < holes ? `${toParText(toPar)} on ${parHoles}` : toParText(toPar);

/** Bar heights for the index trend: 24 for the lowest, 54 for the highest. */
export function barHeights(trend: number[]): number[] {
  const low = Math.min(...trend);
  const spread = Math.max(...trend) - low || 1;
  return trend.map((v) => 24 + ((v - low) / spread) * 30);
}
