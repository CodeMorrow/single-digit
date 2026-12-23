// Hole done: which hole the sheet opens on, and where Save goes. Pure apart from the auto-change memory.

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
 * The hole the round is on after saving `saved`; undefined = that was the last hole, so the round is finished.
 * Scoring a hole other than the current one (the one just left, or an earlier one) doesn't move you.
 */
export function afterSave(holes: number[], saved: number, current: number): number | undefined {
  const i = holes.indexOf(saved);
  if (i === holes.length - 1) return undefined;
  return saved === current ? holes[i + 1] : current;
}
