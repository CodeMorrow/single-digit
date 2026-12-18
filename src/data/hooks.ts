import { useCallback, useEffect, useState } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { type Db, type Table, onChange } from "./db";
import { getCourse, savedCourses } from "./courses";
import { greenTaps } from "./greenTaps";
import { withPlaceholderHoles } from "../sources/osm";
import { getRound, playingRound } from "./rounds";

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

/** The saved course plus the golfer's green taps (`taps`, one per hole number at most); no hole lines gets placeholder holes. */
export function useCourse(id: string) {
  const load = useCallback(
    async (db: Db) => {
      const course = await getCourse(db, id);
      if (!course) return course;
      const { features, tags } = course;
      const holes = withPlaceholderHoles(features.holes, features.greens, tags);
      return { ...course, features: { ...features, holes }, taps: await greenTaps(db, id) };
    },
    [id],
  );
  return useLive(load, COURSE_AND_TAP_TABLES);
}

const ROUND_TABLES = ["round"] as const;

export const usePlayingRound = () => useLive(playingRound, ROUND_TABLES);

export function useRound(id: string) {
  const load = useCallback((db: Db) => getRound(db, id), [id]);
  return useLive(load, ROUND_TABLES);
}
