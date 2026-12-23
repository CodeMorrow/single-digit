import type { SQLiteDatabase } from "expo-sqlite";
import { randomUUID } from "expo-crypto";
import { migrations } from "./migrations";

// The part of expo-sqlite the data layer uses; the Node test passes node:sqlite behind the same shape.
export type Db = Pick<
  SQLiteDatabase,
  "execAsync" | "getFirstAsync" | "getAllAsync" | "runAsync" | "withExclusiveTransactionAsync"
>;

export type Table = "course_ref" | "course" | "course_geo" | "round" | "setting" | "green_tap" | "elevation" | "hole_score" | "tee_set" | "club" | "shot";

export const newId = (): string => randomUUID();
export const now = (): string => new Date().toISOString();

// SQLiteProvider onInit. Each migration runs in one transaction with its user_version bump,
// so a failure leaves the database at the last good version.
export async function migrate(db: Db, list: string[][] = migrations): Promise<void> {
  // WAL is stored in the file, so it also covers the new connection each exclusive transaction opens.
  // Foreign keys stay off (SQLite's default): that pragma is per connection and a no-op inside a
  // transaction, so it can't be on for exclusive transactions. REFERENCES is documentation; the data layer owns writes.
  await db.execAsync("PRAGMA journal_mode = WAL");
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  const current = row?.user_version ?? 0;
  if (current > list.length) throw new Error(`Database is from a newer version of the app (v${current})`);
  for (let v = current; v < list.length; v++) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      for (const sql of list[v]) await txn.execAsync(sql);
      await txn.execAsync(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

// The data layer's own change events (table name), sent after each write it makes.
// Not SQLite's change listener: that fires per row and isn't documented inside exclusive transactions.
const listeners = new Set<(table: Table) => void>();

export function onChange(listener: (table: Table) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitChange(table: Table): void {
  listeners.forEach((listener) => listener(table));
}
