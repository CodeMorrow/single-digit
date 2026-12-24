import { type Db, emitChange, newId, now } from "./db";

export type TeeSet = {
  id: string;
  course_ref_id: string;
  name: string;
  colour: string | null;
  rating: number | null;
  slope: number | null;
  yards: number;
  /** Both in hole order, null where not typed. */
  pars: (number | null)[];
  strokeIndexes: (number | null)[];
  updated_at: string;
};

export type TeeSetEntry = Omit<TeeSet, "id" | "course_ref_id" | "updated_at">;

const between = (n: number, min: number, max: number) => n >= min && n <= max;
const wholeBetween = (n: number, min: number, max: number) => Number.isInteger(n) && between(n, min, max);

// Stroke indexes may repeat or have gaps: the tee still saves, and validStrokeIndexes decides whether there is net.
function check({ name, rating, slope, yards, pars, strokeIndexes }: TeeSetEntry): void {
  if (!name.trim()) throw new Error("A tee set needs a name");
  if (rating !== null && !between(rating, 20, 90)) throw new Error(`Not a course rating: ${rating}`);
  if (slope !== null && !wholeBetween(slope, 55, 155)) throw new Error(`Not a slope: ${slope}`);
  if (!wholeBetween(yards, 1, 9999)) throw new Error(`Not a total in yards: ${yards}`);
  for (const par of pars) if (par !== null && !wholeBetween(par, 3, 6)) throw new Error(`Not a par: ${par}`);
  for (const si of strokeIndexes) if (si !== null && !wholeBetween(si, 1, 99)) throw new Error(`Not a stroke index: ${si}`);
}

/** Adds a tee set, or replaces the one with `id`. Returns its id. Rounds already teed off keep their own copy. */
export async function saveTeeSet(db: Db, courseRefId: string, entry: TeeSetEntry, id?: string): Promise<string> {
  check(entry);
  const values = [
    entry.name.trim(),
    entry.colour,
    entry.rating,
    entry.slope,
    entry.yards,
    JSON.stringify(entry.pars),
    JSON.stringify(entry.strokeIndexes),
  ];
  const t = now();
  const teeId = id ?? newId();
  if (id === undefined) {
    await db.runAsync(
      `INSERT INTO tee_set (name, colour, rating, slope, yards, pars, stroke_indexes, id, course_ref_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...values,
      teeId,
      courseRefId,
      t,
      t,
    );
  } else {
    const { changes } = await db.runAsync(
      `UPDATE tee_set SET name = ?, colour = ?, rating = ?, slope = ?, yards = ?, pars = ?, stroke_indexes = ?, updated_at = ?
       WHERE id = ? AND course_ref_id = ? AND deleted_at IS NULL`,
      ...values,
      t,
      id,
      courseRefId,
    );
    if (!changes) throw new Error("That tee set is gone, so it wasn't saved");
  }
  emitChange("tee_set");
  return teeId;
}

/** Marks the tee set deleted. Rounds already teed off keep their own copy. */
export async function deleteTeeSet(db: Db, id: string): Promise<void> {
  const t = now();
  await db.runAsync("UPDATE tee_set SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", t, t, id);
  emitChange("tee_set");
}

/** The course's tee sets, longest first. */
export async function teeSets(db: Db, courseRefId: string): Promise<TeeSet[]> {
  const rows = await db.getAllAsync<Omit<TeeSet, "pars" | "strokeIndexes"> & { pars: string; stroke_indexes: string }>(
    `SELECT id, course_ref_id, name, colour, rating, slope, yards, pars, stroke_indexes, updated_at FROM tee_set
     WHERE course_ref_id = ? AND deleted_at IS NULL ORDER BY yards DESC, name`,
    courseRefId,
  );
  return rows.map(({ pars, stroke_indexes, ...r }) => ({
    ...r,
    pars: JSON.parse(pars),
    strokeIndexes: JSON.parse(stroke_indexes),
  }));
}
