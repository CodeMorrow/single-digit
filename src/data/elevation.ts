import type { HeightGrid } from "../geo/geo";
import { type Db, emitChange, now } from "./db";

/** Saves (or replaces) one hole's heights. Hole-by-hole, so a fetch that stops keeps the holes already done. */
export async function saveHeights(db: Db, courseRefId: string, holeId: string, grid: HeightGrid): Promise<void> {
  const { origin, stepM, cols, rows, m } = grid;
  if (!(Number.isInteger(cols) && Number.isInteger(rows) && cols > 0 && rows > 0) || m.length !== cols * rows)
    throw new Error(`Height grid has ${m.length} cells, not ${cols} × ${rows}`);
  await db.runAsync(
    `INSERT INTO elevation (course_ref_id, hole_id, grid, saved_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (course_ref_id, hole_id) DO UPDATE SET grid = excluded.grid, saved_at = excluded.saved_at`,
    courseRefId,
    holeId,
    JSON.stringify({ origin, stepM, cols, rows, m }),
    now(),
  );
  emitChange("elevation");
}

/** The course's saved heights by OSM hole id. */
export async function courseHeights(db: Db, courseRefId: string): Promise<Map<string, HeightGrid>> {
  const rows = await db.getAllAsync<{ hole_id: string; grid: string }>(
    "SELECT hole_id, grid FROM elevation WHERE course_ref_id = ?",
    courseRefId,
  );
  const out = new Map<string, HeightGrid>();
  for (const r of rows) {
    try {
      out.set(r.hole_id, JSON.parse(r.grid));
    } catch {
      // a bad row reads as missing, so "Get the rest" fetches that hole again instead of the course losing every hole
    }
  }
  return out;
}
