import { type Feature, type HeightGrid, heightGridPoints, type LonLat } from "../geo/geo";
import type { Hole } from "../sources/osm";
import { getSamples } from "../sources/usgs";
import { type Db, emitChange, now } from "./db";

/** Saves (or replaces) one hole's heights. Hole-by-hole, so a fetch that stops keeps the holes already done. */
export async function saveHeights(db: Db, courseRefId: string, holeId: string, grid: HeightGrid): Promise<void> {
  const { origin, stepM, cols, rows, m } = grid;
  if (!(Number.isInteger(cols) && Number.isInteger(rows) && cols > 0 && rows > 0) || m.length !== cols * rows)
    throw new Error(`Height grid has ${m.length} cells, not ${cols} × ${rows}`);
  await db.runAsync(
    // only while the course is on the phone: this can be queued behind a Remove, and foreign keys are off
    `INSERT INTO elevation (course_ref_id, hole_id, grid, saved_at)
     SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM course WHERE course_ref_id = ?)
     ON CONFLICT (course_ref_id, hole_id) DO UPDATE SET grid = excluded.grid, saved_at = excluded.saved_at`,
    courseRefId,
    holeId,
    JSON.stringify({ origin, stepM, cols, rows, m }),
    now(),
    courseRefId,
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

/** Holes that should have heights and don't: mapped holes (with a line) missing from `saved`. Ids from an older map don't count. */
export const holesWithoutHeights = (holes: Hole[], saved: Map<string, unknown>) => holes.filter((h) => h.line.length && !saved.has(h.id));

const running = new Set<string>();
/** True while fetchHeights runs for this course; it emits `elevation` when this changes. */
export const fetchingHeights = (courseRefId: string) => running.has(courseRefId);
const failures = new Map<string, unknown>();
/** Why the last heights fetch for this course stopped, until the next one starts. */
export const heightsFailure = (courseRefId: string) => failures.get(courseRefId);

type Deps = { getSamples?: (points: LonLat[]) => Promise<(number | null)[]> };

/**
 * Fetches and saves heights for the course's holes that have none, one hole at a time in play order, so a stop keeps
 * the holes done and a re-run fetches only the rest. A hole with no height at all is skipped, not saved. Throws the first failure, and keeps it for `heightsFailure`. A second call while one runs does nothing.
 * Stops quietly if the course is removed meanwhile (foreign keys are off, so a save would leave orphan rows).
 */
export async function fetchHeights(
  db: Db,
  courseRefId: string,
  { holes, greens }: { holes: Hole[]; greens: Feature[] },
  { getSamples: get = getSamples }: Deps = {},
): Promise<void> {
  if (running.has(courseRefId)) return;
  running.add(courseRefId);
  failures.delete(courseRefId);
  emitChange("elevation");
  try {
    for (const h of holesWithoutHeights(holes, await courseHeights(db, courseRefId))) {
      const grid = heightGridPoints(h.line, greens.find((g) => g.id === h.greenId)?.poly)!; // has a line, so not null
      const values = await get(grid.points.map((p) => p.at));
      // no height anywhere: not saved, so the hole stays in "Get the rest" for another try
      if (values.every((v) => v == null)) continue;
      const m: (number | null)[] = new Array(grid.shape.cols * grid.shape.rows).fill(null);
      grid.points.forEach((p, i) => (m[p.cell] = values[i] ?? null));
      if (!(await db.getFirstAsync("SELECT 1 FROM course WHERE course_ref_id = ?", courseRefId))) return;
      await saveHeights(db, courseRefId, h.id, { ...grid.shape, m });
    }
  } catch (e) {
    failures.set(courseRefId, e);
    throw e;
  } finally {
    running.delete(courseRefId);
    emitChange("elevation");
  }
}
