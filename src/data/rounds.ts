import { type Db, emitChange, newId, now } from "./db";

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
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

// Throws if a round is already playing (partial unique index round_one_playing).
export async function teeOff(db: Db, courseRefId: string): Promise<string> {
  const id = newId();
  const t = now();
  await db.runAsync(
    "INSERT INTO round (id, course_ref_id, status, started_at, created_at, updated_at) VALUES (?, ?, 'playing', ?, ?, ?)",
    id,
    courseRefId,
    t,
    t,
    t,
  );
  emitChange("round");
  return id;
}

export function playingRound(db: Db): Promise<Round | null> {
  return db.getFirstAsync<Round>("SELECT * FROM round WHERE status = 'playing' AND deleted_at IS NULL");
}

export function getRound(db: Db, id: string): Promise<Round | null> {
  return db.getFirstAsync<Round>("SELECT * FROM round WHERE id = ? AND deleted_at IS NULL", id);
}

export async function deleteRound(db: Db, id: string): Promise<void> {
  const t = now();
  await db.runAsync("UPDATE round SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", t, t, id);
  emitChange("round");
}
