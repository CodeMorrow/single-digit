import { handicapSummary } from "../golf/roundStrokes";
import { mergedPars } from "../golf/teePick";
import type { Pin } from "../round/yards";
import { fixLogFile, stopFixLog } from "../round/fixLog";
import { type Db, emitChange, newId, now } from "./db";
import { pastRounds } from "./scores";
import { getSettings } from "./settings";
import { teeSets } from "./teeSets";

export type Round = {
  id: string;
  course_ref_id: string;
  status: "playing" | "done";
  started_at: string;
  ended_at: string | null;
  current_hole: number;
  pins: string;
  tee_set_name: string | null;
  rating: number | null;
  slope: number | null;
  pars: string | null;
  stroke_indexes: string | null;
  handicap_index: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type PlayingRound = Round & { course_name: string };

// Throws if a round is already playing (partial unique index round_one_playing).
// Everything about the tee and the index is copied now, so later edits don't change this round (null = unknown).
// pars = par per hole in play order from the map; the tee set's typed par wins where it has one.
export async function teeOff(db: Db, courseRefId: string, pars: (number | null)[] = [], teeSetId?: string): Promise<string> {
  const tee = teeSetId === undefined ? null : (await teeSets(db, courseRefId)).find((t) => t.id === teeSetId);
  if (tee === undefined) throw new Error("That tee set is gone, so the round wasn't started");
  // the GHIN index; with none, the app estimate
  const index = (await getSettings(db)).handicapIndex ?? handicapSummary(await pastRounds(db)).estimate;
  const id = newId();
  const t = now();
  await db.runAsync(
    `INSERT INTO round (id, course_ref_id, status, started_at, tee_set_name, rating, slope, pars, stroke_indexes,
       handicap_index, created_at, updated_at) VALUES (?, ?, 'playing', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    courseRefId,
    t,
    tee?.name ?? null,
    tee?.rating ?? null,
    tee?.slope ?? null,
    JSON.stringify(mergedPars(tee?.pars ?? [], pars)),
    tee ? JSON.stringify(tee.strokeIndexes) : null,
    index,
    t,
    t,
  );
  emitChange("round");
  return id;
}

export function playingRound(db: Db): Promise<PlayingRound | null> {
  return db.getFirstAsync<PlayingRound>(
    `SELECT r.*, c.name AS course_name FROM round r JOIN course_ref c ON c.id = r.course_ref_id
     WHERE r.status = 'playing' AND r.deleted_at IS NULL`,
  );
}

/** A playing round this old asks "End this round?" on Play instead of resuming forever. */
export const OLD_ROUND_MS = 12 * 3600_000;
export const roundIsOld = (r: Pick<Round, "started_at">, nowMs: number) =>
  nowMs - Date.parse(r.started_at) > OLD_ROUND_MS;

// Writes to a playing round only, so a finished or deleted round can't be changed by a late tap.
async function updatePlaying(db: Db, id: string, set: string, ...params: (string | number)[]): Promise<void> {
  const t = now();
  await db.runAsync(
    `UPDATE round SET ${set}, updated_at = ? WHERE id = ? AND status = 'playing' AND deleted_at IS NULL`,
    ...params,
    t,
    id,
  );
  emitChange("round");
}

export const setHole = (db: Db, id: string, hole: number) => updatePlaying(db, id, "current_hole = ?", hole);

// json_set in SQL, so two quick taps on different holes can't overwrite each other.
export const setPin = async (db: Db, id: string, hole: number, pin: Pin) => {
  if (!Number.isInteger(hole)) throw new Error(`Not a hole number: ${hole}`);
  // json(?) so a tapped [lon, lat] is stored as a JSON array, not as text
  return updatePlaying(db, id, "pins = json_set(pins, ?, json(?))", `$."${hole}"`, JSON.stringify(pin));
};

export const endRound = (db: Db, id: string) => updatePlaying(db, id, "status = 'done', ended_at = ?", now());

// The course name comes from course_ref, which outlives the course being removed from the phone.
export function getRound(db: Db, id: string): Promise<PlayingRound | null> {
  return db.getFirstAsync<PlayingRound>(
    "SELECT r.*, c.name AS course_name FROM round r JOIN course_ref c ON c.id = r.course_ref_id WHERE r.id = ? AND r.deleted_at IS NULL",
    id,
  );
}

// Its scores and marked shots are soft-deleted with it, in one transaction. Also deletes the round's fix log: it's a GPS track of the walk and sits in backed-up Documents (owner, 2026-12-17).
// The row goes first; if the file can't be deleted this throws, so the caller can say the log is still there.
export async function deleteRound(db: Db, id: string): Promise<void> {
  const t = now();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync("UPDATE round SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", t, t, id);
    await txn.runAsync("UPDATE hole_score SET deleted_at = ?, updated_at = ? WHERE round_id = ? AND deleted_at IS NULL", t, t, id);
    await txn.runAsync("UPDATE shot SET deleted_at = ?, updated_at = ? WHERE round_id = ? AND deleted_at IS NULL", t, t, id);
  });
  emitChange("round");
  emitChange("hole_score");
  emitChange("shot");
  // a fix arriving while the Round screen closes would otherwise create the file again
  await stopFixLog(id);
  const log = fixLogFile(id);
  if (log.exists) log.delete();
}
