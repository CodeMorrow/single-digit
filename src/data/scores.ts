import { roundDifferential, type Snapshot } from "../golf/roundStrokes";
import { type Fairway, type HoleScore, type Total, totals } from "../golf/score";
import { type Db, emitChange, newId, now } from "./db";

export type ScoreEntry = { score: number; putts?: number | null; penalties?: number | null; fairway?: Fairway | null };

// far past any real course; stops a bad number making roundHoles build a huge card
const MAX_HOLE = 99;

const whole = (n: number, min: number) => Number.isInteger(n) && n >= min;

/**
 * Saves hole `hole` (play order, from 1) of a round, replacing what was there: an optional field left out is cleared.
 * Finished rounds can be written too (fix a score); a deleted round can't.
 */
export async function saveScore(db: Db, roundId: string, hole: number, entry: ScoreEntry): Promise<void> {
  const { score, putts = null, penalties = null, fairway = null } = entry;
  if (!(whole(hole, 1) && hole <= MAX_HOLE)) throw new Error(`Not a hole number: ${hole}`);
  if (!whole(score, 1)) throw new Error(`Not a score: ${score}`);
  if (putts !== null && !(whole(putts, 0) && putts <= score)) throw new Error(`Not a number of putts: ${putts}`);
  if (penalties !== null && !whole(penalties, 0)) throw new Error(`Not a number of penalties: ${penalties}`);
  if ((putts ?? 0) + (penalties ?? 0) > score) throw new Error("Putts and penalties add up to more than the score");
  const t = now();
  const { changes } = await db.runAsync(
    `INSERT INTO hole_score (id, round_id, hole_index, score, putts, penalties, fairway, created_at, updated_at)
     SELECT ?, id, ?, ?, ?, ?, ?, ?, ? FROM round WHERE id = ? AND deleted_at IS NULL
     ON CONFLICT (round_id, hole_index) WHERE deleted_at IS NULL DO UPDATE SET
       score = excluded.score, putts = excluded.putts, penalties = excluded.penalties, fairway = excluded.fairway,
       updated_at = excluded.updated_at`,
    newId(),
    hole,
    score,
    putts,
    penalties,
    fairway,
    t,
    t,
    roundId,
  );
  if (!changes) throw new Error("That round is gone, so the score wasn't saved");
  emitChange("hole_score");
}

export type RoundHole = HoleScore & { penalties: number | null };

type ScoreRow = Omit<RoundHole, "par" | "score"> & { hole_index: number; score: number };

const SCORE_COLUMNS = "hole_index, score, putts, penalties, fairway";

// A round's card from its tee-off pars and saved rows.
function card(parsJson: string | null, rows: ScoreRow[]): RoundHole[] {
  const pars: (number | null)[] = JSON.parse(parsJson ?? "[]");
  const saved = new Map(rows.map(({ hole_index, ...r }) => [hole_index, r]));
  // a saved hole past the snapshot still shows rather than silently dropping out of the total
  const count = Math.max(pars.length, ...saved.keys());
  return Array.from({ length: count }, (_, i) => ({
    par: pars[i] ?? null,
    ...(saved.get(i + 1) ?? { score: null, putts: null, penalties: null, fairway: null }),
  }));
}

/**
 * One entry per course hole, in play order, with `score: null` where nothing is saved, so out and in don't shift.
 * Par comes from the tee-off snapshot. Empty for a deleted or unknown round.
 */
export async function roundHoles(db: Db, roundId: string): Promise<RoundHole[]> {
  const round = await db.getFirstAsync<{ pars: string | null }>(
    "SELECT pars FROM round WHERE id = ? AND deleted_at IS NULL",
    roundId,
  );
  if (!round) return [];
  const rows = await db.getAllAsync<ScoreRow>(
    `SELECT ${SCORE_COLUMNS} FROM hole_score WHERE round_id = ? AND deleted_at IS NULL`,
    roundId,
  );
  return card(round.pars, rows);
}

export type PastRound = { id: string; course_ref_id: string; course_name: string; started_at: string; total: Total; differential: number | null };

/** Finished rounds, newest first, totalled the same way as the scorecard. */
export async function pastRounds(db: Db): Promise<PastRound[]> {
  const rounds = await db.getAllAsync<Pick<PastRound, "id" | "course_ref_id" | "course_name" | "started_at"> & Snapshot>(
    `SELECT r.id, r.course_ref_id, c.name AS course_name, r.started_at, r.rating, r.slope, r.pars, r.stroke_indexes, r.handicap_index
     FROM round r JOIN course_ref c ON c.id = r.course_ref_id
     WHERE r.status = 'done' AND r.deleted_at IS NULL ORDER BY r.started_at DESC`,
  );
  const rows = await db.getAllAsync<ScoreRow & { round_id: string }>(
    `SELECT round_id, ${SCORE_COLUMNS} FROM hole_score WHERE deleted_at IS NULL
     AND round_id IN (SELECT id FROM round WHERE status = 'done' AND deleted_at IS NULL)`,
  );
  const byRound = new Map<string, ScoreRow[]>();
  for (const { round_id, ...row } of rows) {
    const list = byRound.get(round_id);
    if (list) list.push(row);
    else byRound.set(round_id, [row]);
  }
  return rounds.map((r) => {
    const { id, course_ref_id, course_name, started_at } = r;
    const holes = card(r.pars, byRound.get(id) ?? []);
    return { id, course_ref_id, course_name, started_at, total: totals(holes).total, differential: roundDifferential(r, holes) };
  });
}
