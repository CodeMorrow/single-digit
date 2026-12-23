// The club suggestion and this hole's marks, shared by Round and Map.
import { useMemo } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { useClubs, useShots } from "@/data/hooks";
import type { Round } from "@/data/rounds";
import { markBall, setShotClub, setShotLie, undoMark } from "@/data/shots";
import { type HoleLine, lieAt, type LonLat, type Polygon } from "@/geo/geo";
import { type Lie, suggestClub, type Swing } from "@/golf/clubs";
import { saveFailedAlert } from "@/saveFailedAlert";
import { holeMarks, markBlocked, markStrip, oneAtATime } from "./mark";
import type { FixState } from "./useFix";
import type { LiveCourse } from "./useHole";
import { clubTarget, heightsFt, type Pin, playsLikeShown, type RoundYards } from "./yards";

export function useMark(a: {
  round: Round | null | undefined;
  course: LiveCourse | null | undefined;
  hole: HoleLine | undefined;
  holeNo: number;
  green: Polygon | LonLat | undefined;
  pin: Pin;
  gps: FixState;
  yards: RoundYards | null;
}) {
  const { round, course, hole, holeNo, green, pin, gps, yards } = a;
  const db = useSQLiteContext();
  const { data: clubs, error: clubsError } = useClubs();
  const { data: shots, error: shotsError } = useShots();
  // heights at you and the pin: the plays-like card here, and the fix log's on Round
  const grid = hole && course?.heights.get(hole.id);
  const heights = useMemo(() => gps.fix && heightsFt(gps.fix.at, green, pin, grid), [gps.fix, green, pin, grid]);
  const playsLike = yards && heights ? playsLikeShown(yards, heights) : undefined;
  // worked out when the yards change, not on every 1 s tick; waits for the shots, so a typed number never flashes up
  const target = clubTarget(yards, playsLike);
  const club = useMemo(
    () => (target !== undefined && clubs && shots ? suggestClub(clubs, shots, target) : null),
    [target, clubs, shots],
  );
  const marks = useMemo(() => holeMarks(shots ?? [], round?.id, holeNo), [shots, round?.id, holeNo]);
  const strip = markStrip(marks);
  // with the shots unreadable there'd be no strip, so no Undo
  const blocked = shotsError ? "Mark ball is off: your shots couldn't be read." : markBlocked(gps, yards);

  const write = (run: () => Promise<unknown>) => void oneAtATime(run).catch(saveFailedAlert);
  const mark = () => {
    const at = gps.fix?.at;
    // the clock only ticks once a second (and stops in the background), so the fix's age is checked again at the tap
    if (blocked || markBlocked({ ...gps, now: Date.now() }, yards) || !at || !round || !course) return;
    // shortcut: a tap-only green never counts as on the green, so a mark there still gets a club and no "green" lie
    write(() =>
      markBall(db, {
        roundId: round.id,
        holeIndex: holeNo,
        clubId: club?.club.id ?? null,
        swing: club?.swing ?? "full",
        lon: at[0],
        lat: at[1],
        lie: lieAt(at, course.features),
      }),
    );
  };
  return {
    heights,
    playsLike,
    club,
    clubs,
    marks,
    strip,
    blocked,
    error: clubsError ?? shotsError,
    mark,
    undo: () => strip && write(() => undoMark(db, strip.latest.id)),
    setClub: (clubId: string | null, swing: Swing) => strip && setShotClub(db, strip.shot.id, clubId, swing).catch(saveFailedAlert),
    setLie: (lie: Lie) => strip && setShotLie(db, strip.latest.id, lie).catch(saveFailedAlert),
  };
}
