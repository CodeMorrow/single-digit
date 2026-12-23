// Mark ball: when it's allowed, what the strip says, and one write at a time. Pure apart from the tap guard.
import type { Shot, Swing } from "../golf/clubs";
import { type Fix, fixQuality, type RoundYards } from "./yards";

/** Why Mark ball is off, or null. A bad mark spoils two shots, so a weak or old fix doesn't mark. */
export function markBlocked(
  gps: { allowed: boolean | null; fix: Fix | null; now: number; precise: boolean },
  yards: RoundYards | null,
): string | null {
  const { allowed, fix, now, precise } = gps;
  if (!allowed || !fix || !fix.at.every(Number.isFinite)) return "Mark ball needs your location.";
  if (yards?.kind === "away") return "Mark ball works on the course.";
  const { weak, stale } = fixQuality(fix, now, precise);
  return stale ? "Mark ball is waiting for a fresh GPS fix." : weak ? "Mark ball is off while GPS is weak." : null;
}

export const swingName = (name: string, swing: Swing) => (swing === "full" ? name : `${name}, ${swing} swing`);

export type HoleShot = Shot & { clubName: string | null };

export const holeMarks = <S extends Shot>(shots: S[], roundId: string | undefined, holeNo: number) =>
  shots.filter((s) => s.roundId === roundId && s.holeIndex === holeNo);

/**
 * Hole done's list for one hole's marks (oldest first): the club, the yards and where the ball went. The last mark has
 * no yards, and is left out on the green, where it's only there to measure the approach.
 */
export const shotLines = (marks: HoleShot[]) =>
  marks.flatMap((shot, i) => {
    const to = marks[i + 1];
    if (!to && shot.lie === "green") return [];
    const club = shot.clubName === null ? "No club" : swingName(shot.clubName, shot.swing);
    const where = to ? `to ${to.lie === "bunker" ? "sand" : to.lie}` : "no distance";
    return [{ id: shot.id, club, yd: shot.yd, where }];
  });

/**
 * The strip for one hole's marks (oldest first). `latest` is where the ball lies now (Undo and the lie chips);
 * `shot` is the one just measured, or the only mark, which "Change club" changes.
 */
export function markStrip(marks: HoleShot[]) {
  const latest = marks[marks.length - 1];
  if (!latest) return null;
  const shot = marks[marks.length - 2] ?? latest;
  const no = marks.indexOf(shot) + 1;
  const name = no === 1 ? "Tee shot" : `Shot ${no}`;
  const club = shot.clubName === null ? undefined : swingName(shot.clubName, shot.swing);
  const text =
    shot.yd === null
      ? `${name} marked${club ? `: ${club}` : ""}`
      : `${name}: ${club ? `${club} · ` : ""}${shot.yd} yd`;
  return { latest, shot, text };
}

/** A second tap this soon after a write is a double tap: it would mark a 0 yd shot, or undo one mark too many. */
export const TAP_GUARD_MS = 1000;
let writing = false;
let until = 0;

/** Runs `write` unless one is running or just finished; shared by Round and Map. */
export async function oneAtATime(write: () => Promise<unknown>): Promise<void> {
  if (writing || Date.now() < until) return;
  writing = true;
  try {
    await write();
  } finally {
    writing = false;
    until = Date.now() + TAP_GUARD_MS;
  }
}
