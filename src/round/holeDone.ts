// Hole done: which hole the sheet opens on, what Save writes, and where it goes. Pure apart from the auto-change memory.

import type { Fairway } from "../golf/score";

// The hole the app's last auto change left, per round.
// shortcut: memory only, so after a restart the sheet opens on the current hole; store it on the round if that bites.
const autoMoves = new Map<string, { from: number; to: number }>();
export const noteAutoMove = (roundId: string, from: number, to: number) => void autoMoves.set(roundId, { from, to });
export const forgetAutoMove = (roundId: string) => void autoMoves.delete(roundId);

/** The hole just left, if the app moved you on (and you're still there) before you scored it; else the current hole. */
export function openingHole(roundId: string, current: number, scored: (hole: number) => boolean): number {
  const move = autoMoves.get(roundId);
  return move?.to === current && !scored(move.from) ? move.from : current;
}

/**
 * The hole the round is on after saving `saved`; undefined = you're on the last hole and saved it, so the round is finished.
 * Scoring a hole other than the current one (the one just left, an earlier or a later one) doesn't move or finish.
 */
export function afterSave(holes: number[], saved: number, current: number): number | undefined {
  if (saved !== current) return current;
  const i = holes.indexOf(saved);
  return i === holes.length - 1 ? undefined : holes[i + 1];
}

/** What Save does once the score is written: close the sheet, end the round, or move the round to hole `to` and close. */
export function saveStep(fixing: boolean, current: number, next: number | undefined): "back" | "finish" | { to: number } {
  if (fixing) return "back";
  if (next === undefined) return "finish";
  return next === current ? "back" : { to: next };
}

/** A par 3 has no fairway to hit, whatever was picked. */
export const savedFairway = (par: number | null, fairway: Fairway | null) => (par === 3 ? null : fairway);
