import { type Lie, type Mark, shotDistances, type Swing } from "../golf/clubs";
import { type Db, emitChange, newId, now } from "./db";

export type MarkEntry = Omit<Mark, "id" | "markedAt">;

/** Marks where the ball lies on the playing round. Returns the mark's id. */
export async function markBall(db: Db, mark: MarkEntry): Promise<string> {
  const { roundId, holeIndex, clubId, swing, lat, lon, lie } = mark;
  if (!(Number.isInteger(holeIndex) && holeIndex >= 1)) throw new Error(`Not a hole number: ${holeIndex}`);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error(`Not a position: ${lat}, ${lon}`);
  const id = newId();
  const t = now();
  const { changes } = await db.runAsync(
    `INSERT INTO shot (id, round_id, hole_index, club_id, swing, lat, lon, lie, marked_at, created_at, updated_at)
     SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM round WHERE id = ? AND status = 'playing' AND deleted_at IS NULL`,
    id,
    holeIndex,
    clubId,
    swing,
    lat,
    lon,
    lie,
    t,
    t,
    t,
    roundId,
  );
  if (!changes) throw new Error("That round isn't being played, so the ball wasn't marked");
  emitChange("shot");
  return id;
}

async function updateShot(db: Db, id: string, set: string, ...params: (string | null)[]): Promise<void> {
  const { changes } = await db.runAsync(
    `UPDATE shot SET ${set}, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
    ...params,
    now(),
    id,
  );
  if (!changes) throw new Error("That shot is gone, so it wasn't changed");
  emitChange("shot");
}

export const setShotClub = (db: Db, id: string, clubId: string | null, swing: Swing) =>
  updateShot(db, id, "club_id = ?, swing = ?", clubId, swing);

export const setShotLie = (db: Db, id: string, lie: Lie) => updateShot(db, id, "lie = ?", lie);

export const undoMark = (db: Db, id: string) => updateShot(db, id, "deleted_at = ?", now());

/** Every marked shot with its distance, oldest first. A removed club keeps its name here. */
export async function shots(db: Db) {
  const rows = await db.getAllAsync<Mark & { clubName: string | null }>(
    `SELECT s.id, s.round_id AS roundId, s.hole_index AS holeIndex, s.club_id AS clubId, c.name AS clubName, s.swing,
       s.lat, s.lon, s.lie, s.marked_at AS markedAt
     FROM shot s LEFT JOIN club c ON c.id = s.club_id WHERE s.deleted_at IS NULL`,
  );
  return shotDistances(rows);
}
