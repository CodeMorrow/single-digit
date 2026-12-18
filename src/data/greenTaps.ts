import type { LonLat } from "../geo/geo";
import { type Db, emitChange, newId, now } from "./db";

export type GreenTap = { hole: number; at: LonLat };

/**
 * Saves the golfer's tap as hole `hole`'s green (`hole` = the hole number, as the round's pins use). A re-tap soft-deletes the old one first, in the same transaction:
 * the unique index allows one live tap per hole, so that order matters.
 */
export async function setGreenTap(db: Db, courseRefId: string, hole: number, at: LonLat): Promise<void> {
  if (!Number.isInteger(hole)) throw new Error(`Not a hole number: ${hole}`);
  if (!at.every(Number.isFinite)) throw new Error("That tap had no position");
  const t = now();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync(
      "UPDATE green_tap SET deleted_at = ?, updated_at = ? WHERE course_ref_id = ? AND hole_index = ? AND deleted_at IS NULL",
      t,
      t,
      courseRefId,
      hole,
    );
    await txn.runAsync(
      "INSERT INTO green_tap (id, course_ref_id, hole_index, lon, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      newId(),
      courseRefId,
      hole,
      at[0],
      at[1],
      t,
      t,
    );
  });
  // after the commit, so a screen re-querying on the event sees the new row
  emitChange("green_tap");
}

/** The course's live green taps, one per hole at most. */
export async function greenTaps(db: Db, courseRefId: string): Promise<GreenTap[]> {
  const rows = await db.getAllAsync<{ hole_index: number; lon: number; lat: number }>(
    "SELECT hole_index, lon, lat FROM green_tap WHERE course_ref_id = ? AND deleted_at IS NULL ORDER BY hole_index",
    courseRefId,
  );
  return rows.map((r) => ({ hole: r.hole_index, at: [r.lon, r.lat] }));
}
