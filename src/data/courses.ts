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

// Saving a course creates its course_ref, or re-uses the one already there for that OSM id.
export async function courseRefFor(db: Db, c: NewCourseRef): Promise<string> {
  const found = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM course_ref WHERE osm_type = ? AND osm_id = ? AND deleted_at IS NULL",
    c.osm_type,
    c.osm_id,
  );
  if (found) return found.id;
  const id = newId();
  const t = now();
  await db.runAsync(
    "INSERT INTO course_ref (id, osm_type, osm_id, name, lat, lon, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    c.osm_type,
    c.osm_id,
    c.name,
    c.lat,
    c.lon,
    t,
    t,
  );
  emitChange("course_ref");
  return id;
}
