import { parseIndex } from "../golf/indexText";
import { type Db, emitChange, now } from "./db";

/** `handicapIndex` is the golfer's GHIN index, minus for a plus handicap. */
export type Settings = { handicapIndex: number | null; driveYd: number | null };

const LIMITS = {
  // 54.0 is the rules' maximum; -10 is past any real plus handicap
  handicapIndex: (n: number) => n >= -10 && n <= 54 && Number(n.toFixed(1)) === n,
  driveYd: (n: number) => Number.isInteger(n) && n >= 50 && n <= 450,
};

/** What the typed index would save: null = none; undefined = not an index, so nothing is written. */
export function typedIndex(text: string): number | null | undefined {
  const value = parseIndex(text);
  return typeof value === "number" && !LIMITS.handicapIndex(value) ? undefined : value;
}

/** Saves what's in the index field when it differs from what's stored. A failed write is tried again next time. */
export function indexSaver(db: Db, stored: number | null, onError: (e: Error) => void) {
  return (text: string): Promise<void> => {
    const value = typedIndex(text);
    if (value === undefined || value === stored) return Promise.resolve();
    const before = stored;
    stored = value;
    return setSetting(db, "handicapIndex", value).catch((e: Error) => {
      if (stored === value) stored = before;
      onError(e);
    });
  };
}

const DRIVE = { first: 235, min: 100, max: 350 };

/** The stepper's next drive distance; the first press of either button starts at 235. */
export const steppedDrive = (yd: number | null, by: number) =>
  yd === null ? DRIVE.first : Math.min(DRIVE.max, Math.max(DRIVE.min, yd + by));

export const atDriveEnd = (yd: number | null, by: number) => yd !== null && steppedDrive(yd, by) === yd;

/** null clears the setting. */
export async function setSetting(db: Db, key: keyof Settings, value: number | null): Promise<void> {
  if (value === null) {
    await db.runAsync("DELETE FROM setting WHERE key = ?", key);
  } else {
    if (!LIMITS[key](value)) throw new Error(`Not a ${key === "driveYd" ? "drive distance" : "handicap index"}: ${value}`);
    await db.runAsync(
      `INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      String(value),
      now(),
    );
  }
  emitChange("setting");
}

export async function getSettings(db: Db): Promise<Settings> {
  const rows = await db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM setting");
  const stored = new Map(rows.map((r) => [r.key, Number(r.value)]));
  return { handicapIndex: stored.get("handicapIndex") ?? null, driveYd: stored.get("driveYd") ?? null };
}
