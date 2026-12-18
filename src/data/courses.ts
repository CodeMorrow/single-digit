import type { Polygon } from "../geo/geo";
import type { CourseGeo, CourseHit, OsmRef } from "../sources/osm";
import { type Db, emitChange, newId, now } from "./db";

export type CourseRef = {
  id: string;
  osm_type: "way" | "relation";
  osm_id: number;
  name: string;
  lat: number;
  lon: number;
  starred: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type NewCourseRef = Pick<CourseRef, "osm_type" | "osm_id" | "name" | "lat" | "lon">;

// Insert-or-ignore then read, so a double tap on Save can't trip the unique index. Emits nothing:
// callers emit after their transaction commits.
async function insertCourseRef(db: Db, c: NewCourseRef): Promise<{ id: string; created: boolean }> {
  const t = now();
  const { changes } = await db.runAsync(
    `INSERT INTO course_ref (id, osm_type, osm_id, name, lat, lon, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (osm_type, osm_id) WHERE deleted_at IS NULL DO NOTHING`,
    newId(),
    c.osm_type,
    c.osm_id,
    c.name,
    c.lat,
    c.lon,
    t,
    t,
  );
  const row = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM course_ref WHERE osm_type = ? AND osm_id = ? AND deleted_at IS NULL",
    c.osm_type,
    c.osm_id,
  );
  if (!row) throw new Error(`course_ref missing after insert: ${c.osm_type} ${c.osm_id}`);
  return { id: row.id, created: changes > 0 };
}

// Creates the course's course_ref, or re-uses the one already there for that OSM id.
export async function courseRefFor(db: Db, c: NewCourseRef): Promise<string> {
  const { id, created } = await insertCourseRef(db, c);
  if (created) emitChange("course_ref");
  return id;
}

/**
 * A split course (several polygons) is keyed by its smallest OSM ref, so the same pieces always give the same key.
 * shortcut: if mappers merge or split the pieces later, the key can change; re-link by centroid when that happens.
 */
export function courseKey(refs: OsmRef[]): OsmRef {
  return [...refs].sort((a, b) => a.osmType.localeCompare(b.osmType) || a.osmId - b.osmId)[0];
}

const holeIds = (f: Pick<CourseFeatures, "holes">) => JSON.stringify(f.holes.map((h) => h.id));

/**
 * Writes a fetched course in one transaction: course_ref (created or re-used), course and course_geo. Green taps are
 * keyed by hole number, so a re-save drops them when the holes (OSM ids in play order) changed or the old map won't
 * parse: a renumbered hole would otherwise show another hole's tapped green.
 * shortcut: after Remove there's no old map to compare, so taps are kept (they survive a wiped cache); store hole ids
 * on green_tap if renumbering after a Remove turns up.
 */
export async function saveCourse(db: Db, hit: CourseHit, geo: CourseGeo): Promise<string> {
  const key = courseKey(hit.refs);
  const { tags, outline, ...features } = geo;
  const cols = [JSON.stringify(tags), JSON.stringify(outline), JSON.stringify(hit.bounds)];
  const featuresJson = JSON.stringify(features);
  const bytes = [...cols, featuresJson].reduce((n, s) => n + s.length, 0);
  const t = now();
  let saved = { id: "", created: false };
  let tapsDropped = false;
  await db.withExclusiveTransactionAsync(async (txn) => {
    saved = await insertCourseRef(txn, {
      osm_type: key.osmType,
      osm_id: key.osmId,
      name: tags.name ?? hit.name ?? "Golf course",
      lat: hit.center[1],
      lon: hit.center[0],
    });
    await txn.runAsync(
      `INSERT INTO course (course_ref_id, tags, outline, bbox, bytes, saved_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (course_ref_id) DO UPDATE SET tags = excluded.tags, outline = excluded.outline, bbox = excluded.bbox,
         bytes = excluded.bytes, saved_at = excluded.saved_at`,
      saved.id,
      ...cols,
      bytes,
      t,
    );
    const prev = await txn.getFirstAsync<{ features: string }>("SELECT features FROM course_geo WHERE course_ref_id = ?", saved.id);
    let sameHoles = true; // no old map (first save, or after Remove): nothing to compare, taps kept
    if (prev) {
      try {
        sameHoles = holeIds(JSON.parse(prev.features)) === holeIds(features);
      } catch {
        sameHoles = false; // unparseable old map: treat as changed
      }
    }
    if (!sameHoles) {
      const { changes } = await txn.runAsync(
        "UPDATE green_tap SET deleted_at = ?, updated_at = ? WHERE course_ref_id = ? AND deleted_at IS NULL",
        t,
        t,
        saved.id,
      );
      tapsDropped = changes > 0;
    }
    await txn.runAsync(
      `INSERT INTO course_geo (course_ref_id, features, saved_at) VALUES (?, ?, ?)
       ON CONFLICT (course_ref_id) DO UPDATE SET features = excluded.features, saved_at = excluded.saved_at`,
      saved.id,
      featuresJson,
      t,
    );
  });
  // After commit, so a screen re-querying on the event sees the new rows.
  if (saved.created) emitChange("course_ref");
  emitChange("course");
  emitChange("course_geo");
  if (tapsDropped) emitChange("green_tap");
  return saved.id;
}

export type SavedCourse = Pick<CourseRef, "id" | "osm_type" | "osm_id" | "name"> & { bytes: number };

export function savedCourses(db: Db): Promise<SavedCourse[]> {
  return db.getAllAsync<SavedCourse>(
    `SELECT r.id, r.osm_type, r.osm_id, r.name, c.bytes FROM course_ref r JOIN course c ON c.course_ref_id = r.id
     WHERE r.deleted_at IS NULL ORDER BY r.name`,
  );
}

export type CourseFeatures = Omit<CourseGeo, "tags" | "outline">;
export type SavedCourseDetail = SavedCourse & {
  saved_at: string;
  tags: Record<string, string>;
  outline: Polygon[];
  features: CourseFeatures;
};

export async function getCourse(db: Db, id: string): Promise<SavedCourseDetail | null> {
  const row = await db.getFirstAsync<SavedCourse & { saved_at: string; tags: string | null; outline: string | null; features: string }>(
    `SELECT r.id, r.osm_type, r.osm_id, r.name, c.bytes, c.saved_at, c.tags, c.outline, g.features FROM course_ref r
     JOIN course c ON c.course_ref_id = r.id JOIN course_geo g ON g.course_ref_id = r.id
     WHERE r.id = ? AND r.deleted_at IS NULL`,
    id,
  );
  return (
    row && {
      ...row,
      tags: row.tags ? JSON.parse(row.tags) : {},
      outline: row.outline ? JSON.parse(row.outline) : [],
      features: JSON.parse(row.features),
    }
  );
}

export const PLAYING_HERE = "A round on this course is playing";

/**
 * Remove from phone: deletes the cached map (course, course_geo, elevation). The course_ref stays, so rounds played here keep
 * their course. Refused while a round on this course is playing; the check and the delete share one transaction.
 */
export async function removeCourse(db: Db, id: string): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const playing = await txn.getFirstAsync(
      "SELECT 1 FROM round WHERE course_ref_id = ? AND status = 'playing' AND deleted_at IS NULL",
      id,
    );
    if (playing) throw new Error(PLAYING_HERE);
    await txn.runAsync("DELETE FROM elevation WHERE course_ref_id = ?", id);
    await txn.runAsync("DELETE FROM course_geo WHERE course_ref_id = ?", id);
    await txn.runAsync("DELETE FROM course WHERE course_ref_id = ?", id);
  });
  emitChange("course");
  emitChange("course_geo");
  emitChange("elevation");
}
