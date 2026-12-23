import { useCallback, useEffect, useMemo, useState } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { type Db, type Table, onChange } from "./db";
import { clubs } from "./clubs";
import { getCourse, savedCourses } from "./courses";
import { greenTaps } from "./greenTaps";
import { courseHeights, fetchingHeights } from "./elevation";
import { withPlaceholderHoles } from "../sources/osm";
import { getRound, playingRound } from "./rounds";
import { pastRounds, roundHoles } from "./scores";
import { getSettings } from "./settings";
import { shots } from "./shots";
import { teeSets } from "./teeSets";

// Query on mount, and again when the data layer says one of these tables changed.
function useLive<T>(load: (db: Db) => Promise<T>, tables: readonly Table[]): { data?: T; error?: Error } {
  const db = useSQLiteContext();
  // tagged with the load it came from, so a screen never sees another id's result while the new one loads
  const [state, setState] = useState<{ data?: T; error?: Error; from?: typeof load }>({});
  useEffect(() => {
    let latest = 0;
    const run = () => {
      const n = ++latest;
      load(db).then(
        (data) => n === latest && setState({ data, from: load }),
        (error: Error) => n === latest && setState({ error, from: load }),
      );
    };
    run();
    const off = onChange((t) => tables.includes(t) && run());
    return () => {
      latest = -1;
      off();
    };
  }, [db, load, tables]);
  return state.from === load ? { data: state.data, error: state.error } : {};
}

const COURSE_TABLES = ["course_ref", "course", "course_geo"] as const;

export const useSavedCourses = () => useLive(savedCourses, COURSE_TABLES);

const COURSE_AND_TAP_TABLES = [...COURSE_TABLES, "green_tap"] as const;
const HEIGHT_TABLES = ["elevation"] as const;

/**
 * The saved course plus the golfer's green taps (`taps`, one per hole number at most), its saved `heights` by hole id and
 * whether they are `fetching`; no hole lines gets placeholder holes. Heights load on their own, so a heights fetch
 * (one event per hole) doesn't re-read and re-parse the whole course each time.
 */
export function useCourse(id: string) {
  const loadCourse = useCallback(
    async (db: Db) => {
      const course = await getCourse(db, id);
      if (!course) return course;
      const { features, tags } = course;
      const holes = withPlaceholderHoles(features.holes, features.greens, tags);
      return { ...course, features: { ...features, holes }, taps: await greenTaps(db, id) };
    },
    [id],
  );
  const loadHeights = useCallback(async (db: Db) => ({ heights: await courseHeights(db, id), fetching: fetchingHeights(id) }), [id]);
  const c = useLive(loadCourse, COURSE_AND_TAP_TABLES);
  const h = useLive(loadHeights, HEIGHT_TABLES);
  const error = c.error ?? h.error;
  // one object per load, not per render, so screens' memos keyed on it stay put
  const data = useMemo(() => (c.data === null ? null : c.data && h.data && { ...c.data, ...h.data }), [c.data, h.data]);
  return error ? { error } : { data };
}

const ROUND_TABLES = ["round"] as const;

export const usePlayingRound = () => useLive(playingRound, ROUND_TABLES);

export function useRound(id: string) {
  const load = useCallback((db: Db) => getRound(db, id), [id]);
  return useLive(load, ROUND_TABLES);
}

const SETTING_TABLES = ["setting"] as const;

export const useSettings = () => useLive(getSettings, SETTING_TABLES);

const TEE_TABLES = ["tee_set"] as const;

export function useTeeSets(courseRefId: string) {
  const load = useCallback((db: Db) => teeSets(db, courseRefId), [courseRefId]);
  return useLive(load, TEE_TABLES);
}

const SCORE_TABLES = ["round", "hole_score"] as const;

export const usePastRounds = () => useLive(pastRounds, SCORE_TABLES);

export function useRoundHoles(id: string) {
  const load = useCallback((db: Db) => roundHoles(db, id), [id]);
  return useLive(load, SCORE_TABLES);
}

const CLUB_TABLES = ["club"] as const;

export const useClubs = () => useLive(clubs, CLUB_TABLES);

const SHOT_TABLES = ["shot", "club"] as const;

export const useShots = () => useLive(shots, SHOT_TABLES);
