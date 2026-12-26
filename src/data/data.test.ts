/// <reference types="node" />
import { heightGridPoints } from "../geo/geo";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Db, migrate, onChange } from "./db";
import { migrations } from "./migrations";
import { courseRefFor, getCourse, PLAYING_HERE, removeCourse, saveCourse, savedCourses } from "./courses";
import { parseCourse, parseSearch } from "../sources/osm";
import { greenTaps, setGreenTap } from "./greenTaps";
import { courseHeights, fetchHeights, fetchingHeights, heightsFailure, holesWithoutHeights, saveHeights } from "./elevation";
import { fixLog } from "../round/fixLog";
import { pastRounds, roundHoles, saveScore } from "./scores";
import { totals } from "../golf/score";
import { deleteTeeSet, saveTeeSet, type TeeSetEntry, teeSets } from "./teeSets";
import { atDriveEnd, getSettings, indexSaver, setSetting, steppedDrive } from "./settings";
import { addStartingBag, type ClubEntry, clubs, removeClub, saveClub } from "./clubs";
import { markBall, type MarkEntry, setShotClub, setShotLie, shots, undoMark } from "./shots";
import { deleteRound, endRound, getRound, OLD_ROUND_MS, playingRound, roundIsOld, setHole, setPin, teeOff } from "./rounds";

// Fake documents folder: the file names that exist.
const mockFiles = new Set<string>();
jest.mock("expo-file-system", () => ({
  Paths: { document: "documents" },
  File: class {
    name: string;
    constructor(_dir: string, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    delete() {
      mockFiles.delete(this.name);
    }
    create() {
      mockFiles.add(this.name);
    }
    async write() {}
  },
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));

// node:sqlite behind the expo-sqlite methods the data layer uses (variadic params only).
// Differences: foreign keys forced off to match expo-sqlite's default, and the transaction runs on the
// same connection (expo opens a new one with a plain BEGIN); commit/rollback behave the same.
let inTransaction = false;
function memoryDb(): { db: Db; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  const txn = {};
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
      inTransaction = true;
      try {
        await task(txn);
        raw.exec("COMMIT");
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      } finally {
        inTransaction = false;
      }
    },
  };
  Object.assign(txn, db);
  return { db: db as unknown as Db, raw };
}

const version = (raw: DatabaseSync) => (raw.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

const miracleHill = { osm_type: "way" as const, osm_id: 123, name: "Miracle Hill", lat: 41.29, lon: -96.13 };

// A course saved on this phone, without the map a test doesn't need.
const cache = (raw: DatabaseSync, id: string) =>
  raw.prepare("INSERT INTO course (course_ref_id, tags, outline, bbox, bytes, saved_at) VALUES (?, '{}', '[]', '[]', 0, '')").run(id);

async function setup() {
  const { db, raw } = memoryDb();
  await migrate(db);
  const courseId = await courseRefFor(db, miracleHill);
  return { db, raw, courseId };
}

// teeOff writes the newest columns, so a round on an old schema is inserted by hand.
const oldRound = (db: Db, courseId: string) =>
  db.runAsync(
    "INSERT INTO round (id, course_ref_id, status, started_at, pars, created_at, updated_at) VALUES ('old', ?, 'done', 't', '[4]', 't', 't')",
    courseId,
  );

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

// expo runs a transaction on its own connection, so a write that overlaps it fails with "database is locked".
test("writes wait their turn, and a failed one doesn't block the next", async () => {
  let busy = false;
  const ran: string[] = [];
  const write = async (name: string) => {
    if (busy) throw new Error("database is locked");
    busy = true;
    await new Promise((r) => setTimeout(r, 1));
    busy = false;
    ran.push(name);
    if (name === "bad") throw new Error("bad write");
  };
  const { db } = memoryDb();
  const locking = {
    ...db,
    runAsync: (sql: string) => write(sql),
    withExclusiveTransactionAsync: () => write("txn"),
  } as unknown as Db;
  await migrate(locking, []);
  const done = await Promise.allSettled([
    locking.withExclusiveTransactionAsync(async () => {}),
    locking.runAsync("bad"),
    locking.runAsync("after"),
  ]);
  expect(done.map((d) => d.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  expect(ran).toEqual(["txn", "bad", "after"]);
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

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest loads the JSON fixtures
const fixture = (name: string) => require(`../../test/fixtures/osm/${name}.json`);
const miracleHit = parseSearch(fixture("search")).find((h) => h.name === "Miracle Hill Golf Course")!;
const miracleGeo = parseCourse(fixture("miracle-hill"), miracleHit.refs);

test("a saved course reads back whole, and saving again replaces it under the same id", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  const course = await getCourse(db, id);
  expect(course?.name).toBe("Miracle Hill Golf Course");
  expect(course?.tags).toEqual(miracleGeo.tags); // read back for the placeholder holes' `holes` tag
  expect(course?.features.holes).toHaveLength(18);
  expect(course?.features.holes.every((h) => h.greenId)).toBe(true);
  expect(course?.bytes).toBeGreaterThan(10_000);
  expect(await saveCourse(db, miracleHit, miracleGeo)).toBe(id);
  expect(await savedCourses(db)).toEqual([expect.objectContaining({ id, osm_type: "way", osm_id: miracleHit.refs[0].osmId })]);
});

test("save emits its change events after the commit, and none when it fails", async () => {
  const { db, raw } = memoryDb();
  await migrate(db);
  const seen: [string, boolean][] = [];
  const off = onChange((t) => seen.push([t, inTransaction]));
  await saveCourse(db, miracleHit, miracleGeo);
  await saveCourse(db, miracleHit, miracleGeo);
  raw.exec("DROP TABLE course_geo");
  await expect(saveCourse(db, { ...miracleHit, refs: [{ osmType: "way", osmId: 1 }] }, miracleGeo)).rejects.toThrow();
  off();
  expect(seen).toEqual([
    ["course_ref", false],
    ["course", false],
    ["course_geo", false],
    ["course", false],
    ["course_geo", false],
  ]);
  // the failed save rolled back its new course_ref too
  expect(raw.prepare("SELECT count(*) AS n FROM course_ref").get()).toEqual({ n: 1 });
});

test("a re-save drops green taps when the holes changed order or the old map won't parse", async () => {
  const { db, raw } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  await setGreenTap(db, id, 7, [-96.1, 41.29]);
  await saveCourse(db, miracleHit, miracleGeo);
  expect(await greenTaps(db, id)).toEqual([{ hole: 7, at: [-96.1, 41.29] }]);
  const seen: string[] = [];
  const off = onChange((t) => seen.push(t));
  // holes renumbered on OSM (play order gives the numbers): the tap would land on another hole, so it goes
  const [a, b, ...rest] = miracleGeo.holes;
  const swapped = { ...miracleGeo, holes: [b, a, ...rest].map((h, i) => ({ ...h, index: i + 1 })) };
  await saveCourse(db, miracleHit, swapped);
  expect(await greenTaps(db, id)).toEqual([]);
  expect(seen).toContain("green_tap");
  // holes changed again but no taps left: no green_tap event
  seen.length = 0;
  await saveCourse(db, miracleHit, miracleGeo);
  off();
  expect(seen).not.toContain("green_tap");
  // an old map that won't parse can't be compared either
  await setGreenTap(db, id, 7, [-96.1, 41.29]);
  raw.prepare("UPDATE course_geo SET features = '{' WHERE course_ref_id = ?").run(id);
  await saveCourse(db, miracleHit, miracleGeo);
  expect(await greenTaps(db, id)).toEqual([]);
});

test("tee off copies par per hole; hole, pin and end only change a playing round", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId, [4, 3, null]);
  await setHole(db, id, 2);
  await setPin(db, id, 2, "back");
  await setPin(db, id, 3, "front");
  let r = await getRound(db, id);
  expect(JSON.parse(r!.pars!)).toEqual([4, 3, null]);
  expect(r?.current_hole).toBe(2);
  expect(JSON.parse(r!.pins)).toEqual({ "2": "back", "3": "front" });
  // a tapped pin is stored as a JSON array beside the string pins
  await setPin(db, id, 4, [-96.01, 41.25]);
  r = await getRound(db, id);
  expect(JSON.parse(r!.pins)).toEqual({ "2": "back", "3": "front", "4": [-96.01, 41.25] });
  // the hole number goes into a JSON path, so only whole numbers get in
  await expect(setPin(db, id, 1.5, "front")).rejects.toThrow("Not a hole number");
  await endRound(db, id);
  await setHole(db, id, 9);
  r = await getRound(db, id);
  expect(r?.status).toBe("done");
  expect(r?.ended_at).toBeTruthy();
  expect(r?.current_hole).toBe(2);
  expect(await playingRound(db)).toBeNull();
});

test("the playing round carries its course name, and is old after 12 hours", async () => {
  const { db, courseId } = await setup();
  await teeOff(db, courseId);
  const r = (await playingRound(db))!;
  expect(r.course_name).toBe("Miracle Hill");
  const start = Date.parse(r.started_at);
  expect(roundIsOld(r, start + OLD_ROUND_MS)).toBe(false);
  expect(roundIsOld(r, start + OLD_ROUND_MS + 1)).toBe(true);
});

test("remove from phone drops the cached map, keeps the course_ref, and is refused while a round there plays", async () => {
  const { db, raw } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  expect((await getCourse(db, id))?.outline.length).toBeGreaterThan(0);
  const round = await teeOff(db, id);
  await expect(removeCourse(db, id)).rejects.toThrow(PLAYING_HERE);
  expect(await getCourse(db, id)).not.toBeNull();
  await endRound(db, round);
  await removeCourse(db, id);
  expect(await getCourse(db, id)).toBeNull();
  expect(await savedCourses(db)).toEqual([]);
  expect(raw.prepare("SELECT count(*) AS n FROM course_ref").get()).toEqual({ n: 1 });
  expect((await getRound(db, round))?.course_ref_id).toBe(id);
});

test("deleting a round deletes its fix log, and only its own", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId);
  mockFiles.add(`fix-log-${id}.jsonl`).add("fix-log-other.jsonl");
  await deleteRound(db, id);
  expect([...mockFiles]).toEqual(["fix-log-other.jsonl"]);
  await expect(deleteRound(db, "no-log")).resolves.toBeUndefined();
});

test("a fix logged during or after the delete doesn't bring the log back", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId);
  const log = fixLog(id);
  const during = log({ kind: "fix" });
  await deleteRound(db, id);
  await during;
  await log({ kind: "fix" });
  expect(mockFiles.has(`fix-log-${id}.jsonl`)).toBe(false);
});

test("a version 2 database gains the elevation table and keeps its green taps", async () => {
  const { db } = memoryDb();
  await migrate(db, migrations.slice(0, 2));
  const courseId = await courseRefFor(db, miracleHill);
  await setGreenTap(db, courseId, 1, [-96.1, 41.29]);
  await expect(courseHeights(db, courseId)).rejects.toThrow(/no such table/);
  await migrate(db);
  expect(await greenTaps(db, courseId)).toEqual([{ hole: 1, at: [-96.1, 41.29] }]);
  expect(await courseHeights(db, courseId)).toEqual(new Map());
});

test("an older database upgrades in place and keeps its rows", async () => {
  const { db, raw } = memoryDb();
  await migrate(db, migrations.slice(0, 1));
  const courseId = await courseRefFor(db, miracleHill);
  await oldRound(db, courseId);
  const round = "old";
  await migrate(db);
  expect(version(raw)).toBe(migrations.length);
  expect((await getRound(db, round))?.course_ref_id).toBe(courseId);
});

test("a re-tap replaces the hole's green tap in one transaction, and keeps the old row soft-deleted", async () => {
  const { db, raw, courseId } = await setup();
  const seen: [string, boolean][] = [];
  const off = onChange((t) => seen.push([t, inTransaction]));
  await setGreenTap(db, courseId, 7, [-96.1, 41.29]);
  await setGreenTap(db, courseId, 3, [-96.2, 41.28]);
  await setGreenTap(db, courseId, 7, [-96.11, 41.291]);
  off();
  expect(await greenTaps(db, courseId)).toEqual([
    { hole: 3, at: [-96.2, 41.28] },
    { hole: 7, at: [-96.11, 41.291] },
  ]);
  expect(raw.prepare("SELECT count(*) AS n FROM green_tap WHERE deleted_at IS NOT NULL").get()).toEqual({ n: 1 });
  expect(seen).toEqual([
    ["green_tap", false],
    ["green_tap", false],
    ["green_tap", false],
  ]);
  // one live tap per hole: a second live row is refused by the index
  expect(() =>
    raw.exec(
      `INSERT INTO green_tap (id, course_ref_id, hole_index, lon, lat, created_at, updated_at) VALUES ('x', '${courseId}', 7, 0, 0, '', '')`,
    ),
  ).toThrow(/UNIQUE/);
  // refused taps write nothing and send no event
  const before = await greenTaps(db, courseId);
  const off2 = onChange((t) => seen.push([t, inTransaction]));
  await expect(setGreenTap(db, courseId, 7, [NaN, 41.29])).rejects.toThrow("no position");
  await expect(setGreenTap(db, courseId, 7, [-96.1, Infinity])).rejects.toThrow("no position");
  await expect(setGreenTap(db, courseId, 7.5, [-96.1, 41.29])).rejects.toThrow("Not a hole number");
  off2();
  expect(seen).toHaveLength(3);
  expect(await greenTaps(db, courseId)).toEqual(before);
  expect(await greenTaps(db, "other course")).toEqual([]);
  // a re-tap on another course's hole 7 leaves this course's hole 7 alone
  const other = await courseRefFor(db, { ...miracleHill, osm_id: 456 });
  await setGreenTap(db, other, 7, [-95, 41]);
  await setGreenTap(db, other, 7, [-95.1, 41.1]);
  expect(await greenTaps(db, courseId)).toContainEqual({ hole: 7, at: [-96.11, 41.291] });
});

test("green taps survive removing the course from the phone", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  await setGreenTap(db, id, 1, [-96.1, 41.29]);
  await removeCourse(db, id);
  expect(await saveCourse(db, miracleHit, miracleGeo)).toBe(id);
  expect(await greenTaps(db, id)).toEqual([{ hole: 1, at: [-96.1, 41.29] }]);
});

// 3 columns × 2 rows, so a swap of the two shows
const GRID = { origin: [-96.1, 41.27] as [number, number], stepM: 10, cols: 3, rows: 2, m: [318.2, null, 317.8, 319, 320, null] };

test("heights save per hole, read back by OSM hole id with their nulls, and a re-save replaces them", async () => {
  const { db, raw, courseId } = await setup();
  const other = await courseRefFor(db, { ...miracleHill, osm_id: 456 });
  const seen: [string, boolean][] = [];
  const off = onChange((t) => seen.push([t, inTransaction]));
  cache(raw, courseId);
  cache(raw, other);
  await saveHeights(db, courseId, "way/1", GRID);
  await saveHeights(db, courseId, "way/2", { ...GRID, m: [1, 2, 3, 4, 5, 6] });
  await saveHeights(db, other, "way/1", { ...GRID, m: [5, 6, 7, 8, 9, 10] });
  raw.exec("UPDATE elevation SET saved_at = '2026-01-01T00:00:00.000Z'");
  await saveHeights(db, courseId, "way/1", { ...GRID, m: [null, null, null, 300, null, null] });
  off();
  expect(seen).toEqual(Array(4).fill(["elevation", false]));
  const mine = await courseHeights(db, courseId);
  expect([...mine.keys()].sort()).toEqual(["way/1", "way/2"]);
  expect(mine.get("way/1")).toEqual({ ...GRID, m: [null, null, null, 300, null, null] });
  expect(mine.get("way/2")).toEqual({ ...GRID, m: [1, 2, 3, 4, 5, 6] });
  expect((await courseHeights(db, other)).get("way/1")?.m).toEqual([5, 6, 7, 8, 9, 10]);
  expect(raw.prepare("SELECT count(*) AS n FROM elevation").get()).toEqual({ n: 3 });
  const row = raw.prepare("SELECT saved_at FROM elevation WHERE hole_id = 'way/1' AND course_ref_id = ?").get(courseId) as { saved_at: string };
  expect(Date.parse(row.saved_at)).toBeGreaterThan(Date.now() - 60_000); // the re-save moved it on
});

test("a grid whose cells don't match its size writes nothing", async () => {
  const { db, courseId } = await setup();
  const seen: string[] = [];
  const off = onChange((t) => seen.push(t));
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, m: [1, 2, 3, 4, 5] })).rejects.toThrow("5 cells, not 3 × 2");
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, m: [1, 2, 3, 4, 5, 6, 7] })).rejects.toThrow("7 cells, not 3 × 2");
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, cols: 0.5, rows: 2, m: [1] })).rejects.toThrow("1 cells, not 0.5 × 2");
  // each breaks one rule while the cell count still matches
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, cols: 1.5, rows: 4, m: [1, 2, 3, 4, 5, 6] })).rejects.toThrow("not 1.5 × 4");
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, cols: 4, rows: 1.5, m: [1, 2, 3, 4, 5, 6] })).rejects.toThrow("not 4 × 1.5");
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, cols: 0, rows: 5, m: [] })).rejects.toThrow("not 0 × 5");
  await expect(saveHeights(db, courseId, "way/1", { ...GRID, cols: 5, rows: 0, m: [] })).rejects.toThrow("not 5 × 0");
  off();
  expect(seen).toEqual([]);
  expect(await courseHeights(db, courseId)).toEqual(new Map());
});

test("a corrupt row reads as missing; the other holes still read", async () => {
  const { db, raw, courseId } = await setup();
  cache(raw, courseId);
  await saveHeights(db, courseId, "way/1", GRID);
  await saveHeights(db, courseId, "way/2", GRID);
  raw.exec("UPDATE elevation SET grid = '{not json' WHERE hole_id = 'way/2'");
  expect([...(await courseHeights(db, courseId)).keys()]).toEqual(["way/1"]);
});

test("heights that arrive after Remove are not saved", async () => {
  const { db, raw, courseId } = await setup();
  cache(raw, courseId);
  cache(raw, await courseRefFor(db, { ...miracleHill, osm_id: 456 })); // another course stays saved
  await Promise.all([removeCourse(db, courseId), saveHeights(db, courseId, "way/1", GRID)]);
  expect(await courseHeights(db, courseId)).toEqual(new Map());
});

test("remove from phone deletes the course's heights, not another course's, and not while a round there plays", async () => {
  const { db, raw } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  const other = await courseRefFor(db, { ...miracleHill, osm_id: 456 });
  cache(raw, other);
  await saveHeights(db, id, "way/1", GRID);
  await saveHeights(db, other, "way/1", GRID);
  const round = await teeOff(db, id);
  await expect(removeCourse(db, id)).rejects.toThrow(PLAYING_HERE);
  expect((await courseHeights(db, id)).size).toBe(1);
  await endRound(db, round);
  const seen: string[] = [];
  const off = onChange((t) => seen.push(t));
  await removeCourse(db, id);
  off();
  expect(seen).toContain("elevation");
  expect(await courseHeights(db, id)).toEqual(new Map());
  expect((await courseHeights(db, other)).size).toBe(1);
});

// 18 short holes side by side, 200 m apart; hole n starts at lon −96.1 + n × 0.0025
const LON0 = -96.1;
const holes18 = Array.from({ length: 18 }, (_, i) => ({
  id: `way/${100 + i}`,
  index: i + 1,
  line: [
    [LON0 + (i + 1) * 0.0025, 41.27],
    [LON0 + (i + 1) * 0.0025, 41.271],
  ] as [number, number][],
}));
const holeOf = (points: [number, number][]) => Math.round((points[0][0] - LON0) / 0.0025);

test("heights fetch hole by hole; a stop at hole 8 keeps 1–7, and the rerun fetches only 8–18", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  const asked: number[] = [];
  const seen: boolean[] = [];
  const failAt8 = async (points: [number, number][]) => {
    if (!asked.length) expect(seen).toEqual([true]); // the screen hears the start before the first request
    asked.push(holeOf(points));
    if (asked.length === 8) throw new Error("offline");
    return points.map((_, i) => 300 + i);
  };
  const off = onChange((t) => t === "elevation" && seen.push(fetchingHeights(id)));
  await expect(fetchHeights(db, id, { holes: holes18, greens: [] }, { getSamples: failAt8 })).rejects.toThrow("offline");
  off();
  expect(asked).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(seen[0]).toBe(true); // the screen hears it start...
  expect(seen.at(-1)).toBe(false); // ...and stop
  expect(heightsFailure(id)).toEqual(new Error("offline")); // the Course screen says why
  const saved = await courseHeights(db, id);
  expect([...saved.keys()]).toEqual(holes18.slice(0, 7).map((h) => h.id));
  expect(holesWithoutHeights(holes18, saved).map((h) => h.index)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);

  // each value lands in its point's cell; the cells not asked for stay null
  const g = saved.get("way/100")!;
  const cells = heightGridPoints(holes18[0].line)!.points.map((p) => p.cell);
  expect(cells.length).toBeLessThan(g.m.length);
  expect(g.m.length).toBe(g.cols * g.rows);
  g.m.forEach((v, cell) => expect(v).toBe(cells.includes(cell) ? 300 + cells.indexOf(cell) : null));

  asked.length = 0;
  await fetchHeights(db, id, { holes: holes18, greens: [] }, { getSamples: async (p) => (asked.push(holeOf(p)), p.map(() => 1)) });
  expect(asked).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  expect((await courseHeights(db, id)).size).toBe(18);
  expect(heightsFailure(id)).toBeUndefined(); // a new fetch clears the old reason
  expect(fetchingHeights(id)).toBe(false);
});

test("a hole whose heights all come back empty isn't saved, so the next fetch asks again", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  const holes = holes18.slice(0, 2);
  // hole 1: nothing; hole 2: one point has a height
  await fetchHeights(db, id, { holes, greens: [] }, { getSamples: async (p) => p.map((_, i) => (holeOf(p) === 2 && i === 0 ? 300 : null)) });
  expect(holesWithoutHeights(holes, await courseHeights(db, id)).map((h) => h.index)).toEqual([1]);
});

test("heights skip holes with no line, count only current hole ids, and use the hole's green", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  await saveHeights(db, id, "way/old", GRID); // from an older map
  const [h1, h2] = holes18;
  const green = { id: "g1", poly: [[[LON0 + 0.004, 41.272], [LON0 + 0.0045, 41.272], [LON0 + 0.0045, 41.2725], [LON0 + 0.004, 41.272]]] as [number, number][][] };
  const holes = [{ ...h1, greenId: "g1" }, h2, { id: "placeholder-3", index: 3, line: [] }];
  const sizes: number[] = [];
  await fetchHeights(db, id, { holes, greens: [green] }, { getSamples: async (p) => (sizes.push(p.length), p.map(() => 1)) });
  expect(sizes.length).toBe(2);
  expect(sizes[0]).toBeGreaterThan(sizes[1]); // hole 1's green, off its line, adds points
  const saved = await courseHeights(db, id);
  expect(holesWithoutHeights(holes, saved)).toEqual([]);
  expect(holesWithoutHeights(holes, new Map([["way/old", GRID]])).map((h) => h.id)).toEqual(["way/100", "way/101"]);
});

test("a second heights fetch while one runs does nothing, and a removed course gets no more heights", async () => {
  const { db } = memoryDb();
  await migrate(db);
  const id = await saveCourse(db, miracleHit, miracleGeo);
  let calls = 0;
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const asking = new Promise<void>((r) => (started = r));
  const slow = async (p: [number, number][]) => {
    calls++;
    started();
    await gate;
    return p.map(() => 1);
  };
  const first = fetchHeights(db, id, { holes: holes18.slice(0, 3), greens: [] }, { getSamples: slow });
  await asking;
  await fetchHeights(db, id, { holes: holes18.slice(0, 3), greens: [] }, { getSamples: slow });
  expect(calls).toBe(1);
  expect([fetchingHeights(id), fetchingHeights("another-course")]).toEqual([true, false]);
  await removeCourse(db, id); // while hole 1 is being fetched
  release();
  await first;
  expect(calls).toBe(1);
  expect(await courseHeights(db, id)).toEqual(new Map());
  expect(fetchingHeights(id)).toBe(false);
});

const BLANK = { score: null, putts: null, penalties: null, fairway: null };

test("a version 3 database gains hole_score and keeps its round", async () => {
  const { db } = memoryDb();
  await migrate(db, migrations.slice(0, 3));
  const courseId = await courseRefFor(db, miracleHill);
  await oldRound(db, courseId);
  const round = "old";
  await migrate(db);
  await saveScore(db, round, 1, { score: 5 });
  expect(await roundHoles(db, round)).toEqual([{ par: 4, ...BLANK, score: 5 }]);
});

test("a round reads one entry per course hole, so gaps don't shift out and in", async () => {
  const { db, courseId } = await setup();
  const pars = Array.from({ length: 18 }, (_, i) => (i === 1 ? null : 4));
  const id = await teeOff(db, courseId, pars);
  await saveScore(db, id, 10, { score: 6, putts: 3, penalties: 1, fairway: "left" });
  await saveScore(db, id, 2, { score: 3 });
  const holes = await roundHoles(db, id);
  expect(holes).toHaveLength(18);
  expect(holes[0]).toEqual({ par: 4, ...BLANK });
  expect(holes[1]).toEqual({ par: null, ...BLANK, score: 3 });
  expect(holes[9]).toEqual({ par: 4, score: 6, putts: 3, penalties: 1, fairway: "left" });
  const t = totals(holes);
  expect([t.out.score, t.in.score]).toEqual([3, 6]);
});

test("a re-save replaces the hole's score in place, also on a finished round", async () => {
  const { db, raw, courseId } = await setup();
  const id = await teeOff(db, courseId, [4, 4]);
  await saveScore(db, id, 1, { score: 7, putts: 2, penalties: 1, fairway: "right" });
  await saveScore(db, id, 2, { score: 4 });
  await endRound(db, id);
  const other = await teeOff(db, courseId, [4, 4]);
  await saveScore(db, other, 1, { score: 9 });
  const before = raw.prepare("SELECT id FROM hole_score WHERE round_id = ? AND hole_index = 1").get(id);
  const seen: string[] = [];
  const off = onChange((t) => seen.push(t));
  await saveScore(db, id, 1, { score: 5 });
  off();
  expect(seen).toEqual(["hole_score"]);
  // left-out optional fields are cleared
  expect(await roundHoles(db, id)).toEqual([{ par: 4, ...BLANK, score: 5 }, { par: 4, ...BLANK, score: 4 }]);
  expect((await roundHoles(db, other))[0].score).toBe(9);
  expect(raw.prepare("SELECT id FROM hole_score WHERE round_id = ? AND hole_index = 1").get(id)).toEqual(before);
  expect(raw.prepare("SELECT count(*) AS n FROM hole_score").get()).toEqual({ n: 3 });
});

test("a score that makes no sense writes nothing", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId, [4]);
  const seen: string[] = [];
  const off = onChange((t) => seen.push(t));
  for (const hole of [0, 1.5, 100]) await expect(saveScore(db, id, hole, { score: 4 })).rejects.toThrow("Not a hole number");
  for (const score of [0, 4.5, NaN]) await expect(saveScore(db, id, 1, { score })).rejects.toThrow("Not a score");
  for (const putts of [-1, 1.5, 5]) await expect(saveScore(db, id, 1, { score: 4, putts })).rejects.toThrow("putts");
  for (const penalties of [-1, 0.5]) await expect(saveScore(db, id, 1, { score: 4, penalties })).rejects.toThrow("penalties");
  await expect(saveScore(db, id, 1, { score: 4, fairway: "short" as "hit" })).rejects.toThrow(/CHECK/);
  await expect(saveScore(db, "no-round", 1, { score: 4 })).rejects.toThrow("round is gone");
  await expect(saveScore(db, id, 1, { score: 4, putts: 3, penalties: 2 })).rejects.toThrow("add up to more");
  await expect(saveScore(db, id, 1, { score: 4, penalties: 5 })).rejects.toThrow("add up to more");
  off();
  expect(seen).toEqual([]);
  expect(await roundHoles(db, id)).toEqual([{ par: 4, ...BLANK }]);
  // the limits themselves are fine
  await saveScore(db, id, 1, { score: 1, putts: 1, penalties: 0 });
  await saveScore(db, id, 1, { score: 2, putts: 0 });
  await saveScore(db, id, 1, { score: 4, putts: 3, penalties: 1 });
  await saveScore(db, id, 99, { score: 4 });
});

test("a saved hole past the par snapshot still reads", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId);
  expect(await roundHoles(db, id)).toEqual([]);
  await saveScore(db, id, 2, { score: 4 });
  expect(await roundHoles(db, id)).toEqual([{ par: null, ...BLANK }, { par: null, ...BLANK, score: 4 }]);
  expect(await roundHoles(db, "no-round")).toEqual([]);
});

test("deleting a round soft-deletes its scores, in one transaction, and only its own", async () => {
  const { db, raw, courseId } = await setup();
  const first = await teeOff(db, courseId, [4]);
  await saveScore(db, first, 1, { score: 4 });
  await endRound(db, first);
  const second = await teeOff(db, courseId, [4]);
  await saveScore(db, second, 1, { score: 5 });
  const live = () => raw.prepare("SELECT round_id FROM hole_score WHERE deleted_at IS NULL ORDER BY score").all();

  // if the scores can't be deleted, the round stays too
  raw.exec("CREATE TRIGGER no_delete BEFORE UPDATE ON hole_score BEGIN SELECT RAISE(ABORT, 'no'); END");
  await expect(deleteRound(db, second)).rejects.toThrow("no");
  expect(await getRound(db, second)).not.toBeNull();
  raw.exec("DROP TRIGGER no_delete");

  const seen: [string, boolean][] = [];
  const off = onChange((t) => seen.push([t, inTransaction]));
  await deleteRound(db, second);
  off();
  expect(seen).toEqual([["round", false], ["hole_score", false], ["shot", false]]);
  expect(live()).toEqual([{ round_id: first }]);
  expect(raw.prepare("SELECT count(*) AS n FROM hole_score").get()).toEqual({ n: 2 });
  expect(await roundHoles(db, second)).toEqual([]);
  await expect(saveScore(db, second, 1, { score: 4 })).rejects.toThrow("round is gone");
});

test("a soft-deleted score stays out of the card, keeps its deletion time, and the hole can be scored again", async () => {
  const { db, raw, courseId } = await setup();
  const id = await teeOff(db, courseId, [4]);
  await saveScore(db, id, 1, { score: 6 });
  raw.exec("UPDATE hole_score SET deleted_at = 'then'");
  expect(await roundHoles(db, id)).toEqual([{ par: 4, ...BLANK }]);
  await saveScore(db, id, 1, { score: 5 });
  expect((await roundHoles(db, id))[0].score).toBe(5);
  raw.exec("UPDATE hole_score SET created_at = 'made', updated_at = 'made' WHERE deleted_at IS NULL");
  await saveScore(db, id, 1, { score: 4 });
  const row = raw.prepare("SELECT created_at, updated_at FROM hole_score WHERE deleted_at IS NULL").get() as Record<string, string>;
  expect(row.created_at).toBe("made");
  expect(Date.parse(row.updated_at)).toBeGreaterThan(Date.now() - 60_000);
  await deleteRound(db, id);
  expect(raw.prepare("SELECT count(*) AS n FROM hole_score WHERE deleted_at = 'then'").get()).toEqual({ n: 1 });
});

test("a round keeps its course name and card after the course is removed from the phone", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId, [4]);
  await saveScore(db, id, 1, { score: 5 });
  await endRound(db, id);
  const name = (await getRound(db, id))?.course_name;
  await removeCourse(db, courseId);
  expect(name).toBe(miracleHill.name);
  expect((await getRound(db, id))?.course_name).toBe(name);
  expect(await roundHoles(db, id)).toEqual([{ par: 4, ...BLANK, score: 5 }]);
});

test("past rounds lists finished rounds only, newest first, with the scorecard's totals", async () => {
  const { db, raw, courseId } = await setup();
  const older = await teeOff(db, courseId, [4, null, 3]);
  await saveScore(db, older, 1, { score: 5 });
  await saveScore(db, older, 2, { score: 6 });
  await saveScore(db, older, 10, { score: 4 }); // a back-nine hole counts too
  await endRound(db, older);
  raw.prepare("UPDATE round SET started_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(older);
  const gone = await teeOff(db, courseId);
  await endRound(db, gone);
  await deleteRound(db, gone);
  const newer = await teeOff(db, courseId);
  await endRound(db, newer);
  const playing = await teeOff(db, courseId);
  expect((await pastRounds(db)).map((r) => r.id)).toEqual([newer, older]);
  await deleteRound(db, playing);
  await removeCourse(db, courseId);

  const list = await pastRounds(db);
  expect(list[0].total).toEqual({ score: 0, holes: 0, toPar: null, parHoles: 0 });
  expect(list[1]).toMatchObject({ course_ref_id: courseId, course_name: miracleHill.name, started_at: '2026-01-01T00:00:00.000Z', total: { score: 15, holes: 3, toPar: 1, parHoles: 1 } });
});

test("past rounds are read in two queries, each with its own scores", async () => {
  const { db, raw, courseId } = await setup();
  const played: string[] = [];
  for (const score of [3, 4, 5]) {
    const id = await teeOff(db, courseId, [4]);
    await saveScore(db, id, 1, { score });
    await endRound(db, id);
    raw.prepare("UPDATE round SET started_at = ? WHERE id = ?").run(`2026-01-0${score}`, id);
    played.push(id);
  }
  // a soft-deleted score on a kept round stays out of the total
  await saveScore(db, played[0], 2, { score: 9 });
  raw.prepare("UPDATE hole_score SET deleted_at = '2026-01-02' WHERE round_id = ? AND hole_index = 2").run(played[0]);
  const all = jest.spyOn(db, "getAllAsync");
  const first = jest.spyOn(db, "getFirstAsync");
  const list = await pastRounds(db);
  expect(all.mock.calls.length + first.mock.calls.length).toBe(2);
  expect(list.map((r) => [r.id, r.total.score])).toEqual([[played[2], 5], [played[1], 4], [played[0], 3]]);
});

const blue: TeeSetEntry = {
  name: " Blue ",
  colour: "blue",
  rating: 71.4,
  slope: 128,
  yards: 6412,
  pars: [4, null, 3],
  strokeIndexes: [7, null, 15],
};

test("tee sets: add, edit, list by length, per course", async () => {
  const { db, courseId } = await setup();
  const other = await courseRefFor(db, { ...miracleHill, osm_id: 456 });
  const events: string[] = [];
  const off = onChange((t) => events.push(t));
  const red = await saveTeeSet(db, courseId, { ...blue, name: "Red", rating: null, slope: null, yards: 5100 });
  const id = await saveTeeSet(db, courseId, blue);
  await saveTeeSet(db, other, blue);
  expect((await teeSets(db, courseId)).map((t) => t.id)).toEqual([id, red]);
  expect((await teeSets(db, courseId))[0]).toEqual({ ...blue, name: "Blue", id, course_ref_id: courseId, updated_at: expect.any(String) });
  const fixed = { ...blue, name: "Back", colour: null, rating: 72, slope: 130, yards: 5000, pars: [5], strokeIndexes: [1] };
  jest.useFakeTimers({ now: Date.parse("2030-01-01") });
  expect(await saveTeeSet(db, courseId, fixed, id)).toBe(id);
  jest.useRealTimers();
  // an edit counts as the last saved tee, which a new one is prefilled from
  expect((await teeSets(db, courseId)).find((t) => t.id === id)?.updated_at).toBe("2030-01-01T00:00:00.000Z");
  expect((await teeSets(db, courseId))[1]).toEqual({ ...fixed, id, course_ref_id: courseId, updated_at: expect.any(String) });
  await expect(saveTeeSet(db, other, blue, id)).rejects.toThrow(/gone/);
  off();
  expect(events).toEqual(["tee_set", "tee_set", "tee_set", "tee_set"]);
});

test("a deleted tee set is gone from the course, and rounds teed off with it keep their copy", async () => {
  const { db, raw, courseId } = await setup();
  const kept = await saveTeeSet(db, courseId, { ...blue, name: "Red", yards: 5100 });
  const id = await saveTeeSet(db, courseId, blue);
  const round = await teeOff(db, courseId, [], id);
  const before = await getRound(db, round);
  const events: string[] = [];
  const off = onChange((t) => events.push(t));
  jest.useFakeTimers({ now: Date.parse("2030-01-01") });
  await deleteTeeSet(db, id);
  off();
  // a second delete must not move the mark
  jest.setSystemTime(Date.parse("2031-01-01"));
  await deleteTeeSet(db, id);
  jest.useRealTimers();
  expect(events).toEqual(["tee_set"]);
  expect((await teeSets(db, courseId)).map((t) => t.id)).toEqual([kept]);
  // marked, not removed, so the delete can sync later
  expect(raw.prepare("SELECT deleted_at, updated_at FROM tee_set WHERE id = ?").get(id)).toEqual({ deleted_at: "2030-01-01T00:00:00.000Z", updated_at: "2030-01-01T00:00:00.000Z" });
  expect(await getRound(db, round)).toEqual(before);
  await expect(saveTeeSet(db, courseId, blue, id)).rejects.toThrow(/gone/);
});

test.each<[Partial<TeeSetEntry>, RegExp]>([
  [{ name: "  " }, /name/],
  [{ rating: 19.9 }, /rating/],
  [{ rating: 90.1 }, /rating/],
  [{ rating: NaN }, /rating/],
  [{ slope: 54 }, /slope/],
  [{ slope: 156 }, /slope/],
  [{ slope: 113.5 }, /slope/],
  [{ yards: 0 }, /yards/],
  [{ yards: 10000 }, /yards/],
  [{ pars: [2] }, /par/],
  [{ pars: [7] }, /par/],
  [{ strokeIndexes: [0] }, /stroke index/],
  [{ strokeIndexes: [100] }, /stroke index/],
])("a tee set with %j is refused", async (bad, message) => {
  const { db, courseId } = await setup();
  await expect(saveTeeSet(db, courseId, { ...blue, ...bad })).rejects.toThrow(message);
  expect(await teeSets(db, courseId)).toEqual([]);
});

test("settings: save, replace, clear, and refuse bad values", async () => {
  const { db } = await setup();
  expect(await getSettings(db)).toEqual({ handicapIndex: null, driveYd: null });
  await setSetting(db, "handicapIndex", 8.4);
  await setSetting(db, "handicapIndex", -2.1);
  await setSetting(db, "driveYd", 230);
  expect(await getSettings(db)).toEqual({ handicapIndex: -2.1, driveYd: 230 });
  for (const bad of [54.1, -10.1, 8.45, NaN]) await expect(setSetting(db, "handicapIndex", bad)).rejects.toThrow(/index/);
  for (const bad of [49, 451, 230.5]) await expect(setSetting(db, "driveYd", bad)).rejects.toThrow(/drive/);
  await setSetting(db, "handicapIndex", null);
  expect(await getSettings(db)).toEqual({ handicapIndex: null, driveYd: 230 });
});

test("tee off copies the tee and the index onto the round", async () => {
  const { db, courseId } = await setup();
  const tee = await saveTeeSet(db, courseId, blue);
  await setSetting(db, "handicapIndex", 8.4);
  const id = await teeOff(db, courseId, [5, 5, 5, 4], tee);
  await saveTeeSet(db, courseId, { ...blue, name: "Gold", rating: 60, slope: 100, pars: [3, 3, 3] }, tee);
  await setSetting(db, "handicapIndex", 20);
  const round = await getRound(db, id);
  expect(round).toMatchObject({ tee_set_name: "Blue", rating: 71.4, slope: 128, handicap_index: 8.4 });
  expect(JSON.parse(round!.pars!)).toEqual([4, 5, 3, 4]);
  expect(JSON.parse(round!.stroke_indexes!)).toEqual([7, null, 15]);
});

test("tee off with a tee from another course is refused", async () => {
  const { db, courseId } = await setup();
  const tee = await saveTeeSet(db, await courseRefFor(db, { ...miracleHill, osm_id: 456 }), blue);
  await expect(teeOff(db, courseId, [], tee)).rejects.toThrow(/gone/);
  expect(await playingRound(db)).toBeNull();
});

test("migration 005 keeps earlier rounds, with no tee", async () => {
  const { db } = memoryDb();
  await migrate(db, migrations.slice(0, 4));
  const courseId = await courseRefFor(db, miracleHill);
  await oldRound(db, courseId);
  await migrate(db);
  expect(await getRound(db, "old")).toMatchObject({ pars: "[4]", stroke_indexes: null, handicap_index: null });
});

test("the limits themselves are accepted", async () => {
  const { db, courseId } = await setup();
  const low = { ...blue, rating: 20, slope: 55, yards: 1, pars: [3], strokeIndexes: [1] };
  const high = { ...blue, rating: 90, slope: 155, yards: 9999, pars: [6], strokeIndexes: [99] };
  await saveTeeSet(db, courseId, low);
  await saveTeeSet(db, courseId, high);
  expect(await teeSets(db, courseId)).toHaveLength(2);
  const events: string[] = [];
  const off = onChange((t) => events.push(t));
  for (const n of [-10, 54]) await setSetting(db, "handicapIndex", n);
  for (const n of [50, 450]) await setSetting(db, "driveYd", n);
  off();
  expect(await getSettings(db)).toEqual({ handicapIndex: 54, driveYd: 450 });
  expect(events).toEqual(["setting", "setting", "setting", "setting"]);
});

// nothing in the app deletes a tee set yet, so the row is marked by hand
test("a deleted tee set is not listed, edited or teed off", async () => {
  const { db, raw, courseId } = await setup();
  const id = await saveTeeSet(db, courseId, blue);
  raw.exec("UPDATE tee_set SET deleted_at = 't'");
  expect(await teeSets(db, courseId)).toEqual([]);
  await expect(saveTeeSet(db, courseId, blue, id)).rejects.toThrow(/gone/);
  await expect(teeOff(db, courseId, [], id)).rejects.toThrow(/gone/);
});

test("tee off keeps every par typed on the tee when the map has fewer holes", async () => {
  const { db, courseId } = await setup();
  const id = await teeOff(db, courseId, [], await saveTeeSet(db, courseId, blue));
  expect(JSON.parse((await getRound(db, id))!.pars!)).toEqual([4, null, 3]);
});

test("a round with no tee still copies the index, a scratch 0 included", async () => {
  const { db, courseId } = await setup();
  await setSetting(db, "handicapIndex", 0);
  const id = await teeOff(db, courseId, [4]);
  expect(await getRound(db, id)).toMatchObject({ handicap_index: 0, tee_set_name: null, stroke_indexes: null });
});

test("the index field saves what changed, skips bad text, and retries a failed write", async () => {
  const { db } = await setup();
  let fail = false;
  let writes = 0;
  const flaky = {
    ...db,
    runAsync: async (sql: string, ...p: string[]) => {
      writes++;
      if (fail) throw new Error("locked");
      return db.runAsync(sql, ...p);
    },
  } as Db;
  const errors: string[] = [];
  const save = indexSaver(flaky, null, (e) => errors.push(e.message));
  for (const text of ["", "+", "55", "+11"]) await save(text);
  expect(writes).toBe(0);
  await save("8.4");
  await save("8.4");
  expect(writes).toBe(1);
  fail = true;
  await save("9");
  fail = false;
  await save("9");
  expect([errors, (await getSettings(db)).handicapIndex]).toEqual([["locked"], 9]);
  await save("");
  expect((await getSettings(db)).handicapIndex).toBeNull();
});

test("the drive stepper starts at 235 and stops at 100 and 350", () => {
  expect([steppedDrive(null, -5), steppedDrive(235, 5), steppedDrive(100, -5), steppedDrive(350, 5)]).toEqual([235, 240, 100, 350]);
  expect([atDriveEnd(null, -5), atDriveEnd(100, -5), atDriveEnd(100, 5), atDriveEnd(350, 5)]).toEqual([false, true, false, true]);
});

test("with no GHIN index, tee off copies the app estimate from finished rounds", async () => {
  const { db, courseId } = await setup();
  const pars = Array(18).fill(4);
  const teeId = await saveTeeSet(db, courseId, { name: "Blue", colour: null, rating: 72, slope: 113, yards: 6500, pars, strokeIndexes: pars.map((_, i) => i + 1) });
  for (const score of [5, 5, 5]) {
    const id = await teeOff(db, courseId, pars, teeId);
    expect((await getRound(db, id))?.handicap_index).toBeNull();
    for (let hole = 1; hole <= 18; hole++) await saveScore(db, id, hole, { score });
    await endRound(db, id);
  }
  expect((await pastRounds(db)).map((r) => r.differential)).toEqual([18, 18, 18]);
  const estimated = await teeOff(db, courseId, pars, teeId);
  expect((await getRound(db, estimated))?.handicap_index).toBe(16);
  await endRound(db, estimated);
  await setSetting(db, "handicapIndex", 8.4);
  const official = await teeOff(db, courseId, pars, teeId);
  expect((await getRound(db, official))?.handicap_index).toBe(8.4);
  // the round's own index sets the cap: 8 strokes, so the 12 on hole 1 counts as net double bogey 7
  for (let hole = 1; hole <= 18; hole++) await saveScore(db, official, hole, { score: hole === 1 ? 12 : 5 });
  await endRound(db, official);
  expect((await pastRounds(db)).find((r) => r.id === official)?.differential).toBe(20);
});

const iron: ClubEntry = { type: "iron", name: " 7-iron ", carryYd: 160, chestYd: null, waistYd: null, kneeYd: null };

test("the bag saves, sorts longest first, and a new distance alone restarts its count", async () => {
  const { db } = await setup();
  jest.useFakeTimers({ now: new Date("2027-05-01T00:00:00Z") });
  const id = await saveClub(db, iron);
  await saveClub(db, { ...iron, type: "wedge", name: "56°", carryYd: 85, chestYd: 70, waistYd: 55, kneeYd: 35 });
  expect((await clubs(db)).map((c) => c.name)).toEqual(["7-iron", "56°"]);
  expect((await clubs(db))[1]).toMatchObject({ type: "wedge", carryYd: 85, chestYd: 70, waistYd: 55, kneeYd: 35 });

  jest.setSystemTime(new Date("2027-05-02T00:00:00Z"));
  const edit: ClubEntry = { type: "hybrid", name: "7i", carryYd: 160, chestYd: 120, waistYd: 90, kneeYd: 40 };
  await saveClub(db, edit, id);
  expect((await clubs(db))[0]).toEqual({ ...edit, id, carrySetAt: "2027-05-01T00:00:00.000Z" });
  await saveClub(db, { ...iron, carryYd: 155 }, id);
  expect((await clubs(db))[0]).toMatchObject({ carryYd: 155, carrySetAt: "2027-05-02T00:00:00.000Z" });
  jest.useRealTimers();

  await removeClub(db, id);
  expect((await clubs(db)).map((c) => c.name)).toEqual(["56°"]);
  await expect(saveClub(db, iron, id)).rejects.toThrow("gone");
});

test.each<Partial<ClubEntry>>([
  { name: "  " },
  { carryYd: 0 },
  { carryYd: 451 },
  { carryYd: 150.5 },
  { carryYd: NaN },
  { chestYd: 0 },
  { waistYd: -1 },
  { kneeYd: 1.5 },
])("a club with %o is refused", async (bad) => {
  const { db } = await setup();
  await expect(saveClub(db, { ...iron, ...bad })).rejects.toThrow();
  expect(await clubs(db)).toEqual([]);
});

test("the starting bag fills an empty bag once", async () => {
  const { db } = await setup();
  const events: string[] = [];
  const off = onChange((t) => events.push(t));
  await addStartingBag(db, 235);
  await addStartingBag(db, 200);
  const bag = await clubs(db);
  expect(bag).toHaveLength(11);
  expect(bag[0]).toMatchObject({ name: "Driver", carryYd: 235 });
  for (const c of bag) await removeClub(db, c.id);
  events.length = 0;
  // a bag emptied by hand can be started again, and both writes announce themselves
  await addStartingBag(db, 200);
  await saveClub(db, iron);
  expect(events).toEqual(["club", "club"]);
  expect(await clubs(db)).toHaveLength(12);
  off();
});

async function marked() {
  const { db, raw, courseId } = await setup();
  const roundId = await teeOff(db, courseId);
  const clubId = await saveClub(db, iron);
  const mark = { roundId, holeIndex: 1, clubId, swing: "full" as const, lat: 41.3, lon: -96.13, lie: "fairway" as const };
  return { db, raw, courseId, roundId, clubId, mark };
}

test("marks read back with distances, can be changed and undone, and keep a removed club's name", async () => {
  const { db, clubId, mark } = await marked();
  const events: string[] = [];
  const off = onChange((t) => events.push(t));
  jest.useFakeTimers({ now: new Date("2027-05-01T00:00:00Z") });
  const first = await markBall(db, mark);
  jest.setSystemTime(new Date("2027-05-01T00:05:00Z"));
  const second = await markBall(db, { ...mark, lat: 41.301 });
  jest.useRealTimers();
  expect(await shots(db)).toEqual([
    { ...mark, id: first, clubName: "7-iron", markedAt: "2027-05-01T00:00:00.000Z", yd: 122 },
    { ...mark, id: second, lat: 41.301, clubName: "7-iron", markedAt: "2027-05-01T00:05:00.000Z", yd: null },
  ]);

  await setShotClub(db, first, null, "waist");
  await setShotLie(db, first, "recovery");
  expect((await shots(db))[0]).toMatchObject({ clubId: null, clubName: null, swing: "waist", lie: "recovery" });

  await undoMark(db, second);
  await expect(setShotLie(db, second, "rough")).rejects.toThrow("gone");
  await setShotClub(db, first, clubId, "full");
  await removeClub(db, clubId);
  expect(await shots(db)).toMatchObject([{ id: first, clubName: "7-iron", yd: null }]);
  expect(events).toEqual(["shot", "shot", "shot", "shot", "shot", "shot", "club"]);
  off();
});

test.each<[string, Partial<MarkEntry>]>([
  ["hole 0", { holeIndex: 0 }],
  ["half a hole", { holeIndex: 1.5 }],
  ["no latitude", { lat: NaN }],
  ["a latitude off the earth", { lat: 91 }],
  ["a longitude off the earth", { lon: 181 }],
  ["an unknown round", { roundId: "nope" }],
])("a mark with %s is refused", async (_, bad) => {
  const { db, mark } = await marked();
  await expect(markBall(db, { ...mark, ...bad })).rejects.toThrow();
  expect(await shots(db)).toEqual([]);
});

test("deleting a round removes its shot rows, undone marks too, and no other round's", async () => {
  const { db, raw, courseId, roundId, mark } = await marked();
  await markBall(db, mark);
  await undoMark(db, await markBall(db, mark));
  await endRound(db, roundId);
  const next = await teeOff(db, courseId);
  await markBall(db, { ...mark, roundId: next });
  await deleteRound(db, roundId);
  expect(raw.prepare("SELECT round_id FROM shot").all()).toEqual([{ round_id: next }]);
});

test("a finished round takes no marks, and deleting a round deletes only its shots", async () => {
  const { db, courseId, roundId, mark } = await marked();
  await markBall(db, mark);
  await endRound(db, roundId);
  await expect(markBall(db, mark)).rejects.toThrow("isn't being played");
  const next = await teeOff(db, courseId);
  await markBall(db, { ...mark, roundId: next });
  await deleteRound(db, roundId);
  expect((await shots(db)).map((s) => s.roundId)).toEqual([next]);
  // a deleted round keeps its status, so the mark must look at deleted_at too
  await deleteRound(db, next);
  await expect(markBall(db, { ...mark, roundId: next })).rejects.toThrow("isn't being played");
  const last = await teeOff(db, courseId);
  await markBall(db, { ...mark, roundId: last });
  expect((await shots(db)).map((s) => s.roundId)).toEqual([last]);
});

test("a version 5 database gains the bag and shots and keeps its rounds", async () => {
  const { db, raw } = memoryDb();
  await migrate(db, migrations.slice(0, 5));
  await oldRound(db, await courseRefFor(db, miracleHill));
  await migrate(db);
  expect(version(raw)).toBe(6);
  expect(await getRound(db, "old")).toMatchObject({ pars: "[4]" });
  expect(await clubs(db)).toEqual([]);
  await deleteRound(db, "old");
  expect(await getRound(db, "old")).toBeNull();
});

test("the bag trims on edit, takes 450 yards, and orders a tie by name", async () => {
  const { db } = await setup();
  const id = await saveClub(db, { ...iron, name: "b", carryYd: 450 });
  await saveClub(db, { ...iron, name: "a", carryYd: 450 });
  expect((await clubs(db)).map((c) => c.name)).toEqual(["a", "b"]);
  await saveClub(db, { ...iron, name: " c ", carryYd: 450 }, id);
  expect((await clubs(db)).map((c) => c.name)).toEqual(["a", "c"]);
});
