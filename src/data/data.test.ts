/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Db, migrate, onChange } from "./db";
import { migrations } from "./migrations";
import { courseRefFor } from "./courses";
import { deleteRound, getRound, playingRound, teeOff } from "./rounds";

jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));

// node:sqlite behind the expo-sqlite methods the data layer uses (variadic params only).
// Differences: foreign keys forced off to match expo-sqlite's default, and the transaction runs on the
// same connection (expo opens a new one with a plain BEGIN); commit/rollback behave the same.
function memoryDb(): { db: Db; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  const db = {
    execAsync: async (sql: string) => void raw.exec(sql),
    getFirstAsync: async (sql: string, ...p: SQLInputValue[]) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql: string, ...p: SQLInputValue[]) => raw.prepare(sql).all(...p),
    runAsync: async (sql: string, ...p: SQLInputValue[]) => {
      const r = raw.prepare(sql).run(...p);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    withExclusiveTransactionAsync: async (task: (txn: unknown) => Promise<void>) => {
      raw.exec("BEGIN EXCLUSIVE");
      try {
        await task(db);
        raw.exec("COMMIT");
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db: db as unknown as Db, raw };
}

const version = (raw: DatabaseSync) => (raw.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

const miracleHill = { osm_type: "way" as const, osm_id: 123, name: "Miracle Hill", lat: 41.29, lon: -96.13 };

async function setup() {
  const { db, raw } = memoryDb();
  await migrate(db);
  const courseId = await courseRefFor(db, miracleHill);
  return { db, raw, courseId };
}

test("migrates to the latest version, and a re-run is a no-op", async () => {
  const { db, raw, courseId } = await setup();
  expect(version(raw)).toBe(migrations.length);
  await migrate(db);
  expect(version(raw)).toBe(migrations.length);
  expect(await courseRefFor(db, miracleHill)).toBe(courseId);
});

test("a failed migration rolls back with its version bump", async () => {
  const { db, raw } = memoryDb();
  await migrate(db);
  // Fail on the bump itself, after the migration's DDL has run in the same transaction.
  const failingBump = {
    ...db,
    withExclusiveTransactionAsync: (task: (txn: Db) => Promise<void>) =>
      db.withExclusiveTransactionAsync((txn) =>
        task({
          ...txn,
          execAsync: async (sql: string) => {
            if (sql.startsWith("PRAGMA user_version =")) throw new Error("bump failed");
            return txn.execAsync(sql);
          },
        } as unknown as Db),
      ),
  } as Db;
  await expect(migrate(failingBump, [...migrations, ["CREATE TABLE half_done (a)"]])).rejects.toThrow("bump failed");
  expect(version(raw)).toBe(migrations.length);
  expect(raw.prepare("SELECT name FROM sqlite_master WHERE name = 'half_done'").get()).toBeUndefined();
});

test("a database from a newer app version is refused", async () => {
  const { db, raw } = memoryDb();
  raw.exec(`PRAGMA user_version = ${migrations.length + 1}`);
  await expect(migrate(db)).rejects.toThrow(/newer version/);
});

test("a second playing round is refused", async () => {
  const { db, courseId } = await setup();
  const first = await teeOff(db, courseId);
  await expect(teeOff(db, courseId)).rejects.toThrow(/UNIQUE/);
  expect((await playingRound(db))?.id).toBe(first);
});

test("soft-deleted rows don't come back, and free the playing slot", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId);
  await deleteRound(db, id);
  expect(await getRound(db, id)).toBeNull();
  expect(await playingRound(db)).toBeNull();
  const next = await teeOff(db, courseId);
  expect((await playingRound(db))?.id).toBe(next);
});

test("saving the same course twice at once re-uses one course_ref", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const [a, b] = await Promise.all([courseRefFor(db, miracleHill), courseRefFor(db, miracleHill)]);
  expect(a).toBe(b);
});

test("writes emit a change event with the table name", async () => {
  const { db, courseId } = await setup();
  const seen: string[] = [];
  const off = onChange((t) => seen.push(t));
  await teeOff(db, courseId);
  off();
  await teeOff(db, courseId).catch(() => {});
  expect(seen).toEqual(["round"]);
});
