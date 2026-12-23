// The Round screen's field-test record and auto hole change: one fix-log line per new fix, with what the screen showed
// for it, and a move to the next hole when a good fix is on its tee (autoHoleTo).
import { useEffect, useRef } from "react";
import type { Db } from "@/data/db";
import { setHole } from "@/data/rounds";
import type { Round } from "@/data/rounds";
import type { LonLat, Polygon } from "@/geo/geo";
import type { LiveCourse } from "./useHole";
import type { FixState } from "./useFix";
import { forgetAutoMove, noteAutoMove } from "./holeDone";
import { type Pin, type RoundYards, autoHoleTo, isTap } from "./yards";

export function useRoundLog(a: {
  db: Db;
  round: Round | null | undefined;
  course: LiveCourse | null | undefined;
  gps: FixState;
  yards: RoundYards | null;
  heights: { youFt: number | null; pinFt: number | null } | null | undefined;
  holeNo: number;
  pin: Pin;
  green: Polygon | LonLat | undefined;
  log: (entry: object) => Promise<void>;
  /** undefined after a good write clears the error. */
  onLogError: (message?: string) => void;
  onSaveError: (e: Error) => void;
}): { goTo: (n: number) => void } {
  const { db, round, course, gps, yards, heights, holeNo, pin, green, log, onLogError, onSaveError } = a;
  // this effect also runs on the 1 s tick; `logged` keeps it to one line per fix
  const logged = useRef<FixState["fix"]>(null);
  // the 2 min hold after a hand pick (memory only: no hold after a restart), and the hole an auto change already left
  const lastHandAt = useRef<number>(undefined);
  const autoFrom = useRef<number>(undefined);

  useEffect(() => {
    const f = gps.fix;
    if (!f || !yards || round?.status !== "playing" || f === logged.current) return;
    logged.current = f;
    const line = {
      kind: "fix",
      t: f.time,
      // the clock the shown yards were judged with (stale = now - t > 10 s), so a replay gets the same answer
      now: gps.now,
      lon: f.at[0],
      lat: f.at[1],
      acc: f.accuracyM,
      precise: gps.precise,
      hole: holeNo,
      pin,
      // so a replay can rebuild a tap-only hole
      ...(green ? (isTap(green) ? { green: "tap", tap: green } : { green: "polygon" }) : {}),
      shown: yards,
      youFt: heights?.youFt ?? null,
      pinFt: heights?.pinFt ?? null,
    };
    log(line).then(
      () => onLogError(undefined),
      (e: Error) => onLogError(e.message),
    );

    if (!course) return;
    const to = autoHoleTo({
      at: f.at,
      yards,
      holeNo,
      now: Date.now(),
      lastHandAt: lastHandAt.current,
      autoFrom: autoFrom.current,
      features: course.features,
    });
    if (to === undefined) return;
    // autoFrom stops a second change before the round re-reads
    autoFrom.current = holeNo;
    noteAutoMove(round.id, holeNo, to);
    // logged now, not after the save, so it sits right after the fix line that caused it (the replay checks that pair)
    log({ kind: "hole", from: holeNo, to, by: "auto", t: f.time }).catch((e: Error) => onLogError(e.message));
    setHole(db, round.id, to).catch(onSaveError);
  }, [gps.fix, gps.now, gps.precise, holeNo, pin, green, yards, heights, log, round, course, db, onLogError, onSaveError]);

  const goTo = (n: number) => {
    if (!round) return;
    lastHandAt.current = Date.now();
    autoFrom.current = undefined;
    forgetAutoMove(round.id);
    log({ kind: "hole", from: holeNo, to: n, by: "hand", t: Date.now() }).catch((e: Error) => onLogError(e.message));
    setHole(db, round.id, n).catch(onSaveError);
  };
  return { goTo };
}
