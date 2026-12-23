import { type Club, startingBag } from "../golf/clubs";
import { type Db, emitChange, newId, now } from "./db";

export type ClubEntry = Omit<Club, "id" | "carrySetAt">;

const yards = (n: number) => Number.isInteger(n) && n >= 1 && n <= 450;

function check({ name, carryYd, chestYd, waistYd, kneeYd }: ClubEntry): void {
  if (!name.trim()) throw new Error("A club needs a name");
  for (const yd of [carryYd, chestYd, waistYd, kneeYd])
    if (yd !== null && !yards(yd)) throw new Error(`Not a distance in yards: ${yd}`);
}

const INSERT = `INSERT INTO club (id, type, name, carry_yd, carry_set_at, chest_yd, waist_yd, knee_yd, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const row = (id: string, c: ClubEntry, t: string) =>
  [id, c.type, c.name.trim(), c.carryYd, t, c.chestYd, c.waistYd, c.kneeYd, t, t] as const;

/** The bag, longest typed number first. */
export function clubs(db: Db): Promise<Club[]> {
  return db.getAllAsync<Club>(
    `SELECT id, type, name, carry_yd AS carryYd, carry_set_at AS carrySetAt, chest_yd AS chestYd, waist_yd AS waistYd,
       knee_yd AS kneeYd FROM club WHERE deleted_at IS NULL ORDER BY carry_yd DESC, name, id`,
  );
}

/** Adds a club, or replaces the one with `id`. Returns its id. A new distance restarts the count of measured shots. */
export async function saveClub(db: Db, entry: ClubEntry, id?: string): Promise<string> {
  check(entry);
  const t = now();
  const clubId = id ?? newId();
  if (id === undefined) {
    await db.runAsync(INSERT, ...row(clubId, entry, t));
  } else {
    const { type, name, carryYd, chestYd, waistYd, kneeYd } = entry;
    // every right-hand side reads the row as it was, so the CASE compares with the old distance
    const { changes } = await db.runAsync(
      `UPDATE club SET carry_set_at = CASE WHEN carry_yd = ? THEN carry_set_at ELSE ? END, type = ?, name = ?, carry_yd = ?,
         chest_yd = ?, waist_yd = ?, knee_yd = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
      carryYd,
      t,
      type,
      name.trim(),
      carryYd,
      chestYd,
      waistYd,
      kneeYd,
      t,
      id,
    );
    if (!changes) throw new Error("That club is gone, so it wasn't saved");
  }
  emitChange("club");
  return clubId;
}

/** Its marked shots stay, under its name. */
export async function removeClub(db: Db, id: string): Promise<void> {
  const t = now();
  await db.runAsync("UPDATE club SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", t, t, id);
  emitChange("club");
}

/** Fills an empty bag from the drive distance; does nothing if there's a club already, so a double tap adds one bag. */
export async function addStartingBag(db: Db, driveYd: number): Promise<void> {
  const bag = startingBag(driveYd).map((c) => ({ ...c, chestYd: null, waistYd: null, kneeYd: null }));
  bag.forEach(check);
  const t = now();
  await db.withExclusiveTransactionAsync(async (txn) => {
    if (await txn.getFirstAsync("SELECT 1 FROM club WHERE deleted_at IS NULL")) return;
    for (const club of bag) await txn.runAsync(INSERT, ...row(newId(), club, t));
  });
  emitChange("club");
}
