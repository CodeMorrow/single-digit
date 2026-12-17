import { useCallback, useEffect, useState } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { type Db, type Table, onChange } from "./db";
import { getCourse, savedCourses } from "./courses";
import { getRound, playingRound } from "./rounds";

// Query on mount, and again when the data layer says one of these tables changed.
function useLive<T>(load: (db: Db) => Promise<T>, tables: readonly Table[]): { data?: T; error?: Error } {
  const db = useSQLiteContext();
  const [state, setState] = useState<{ data?: T; error?: Error }>({});
  useEffect(() => {
    let latest = 0;
    const run = () => {
      const n = ++latest;
      load(db).then(
        (data) => n === latest && setState({ data }),
        (error: Error) => n === latest && setState({ error }),
      );
    };
    run();
    const off = onChange((t) => tables.includes(t) && run());
    return () => {
      latest = -1;
      off();
    };
  }, [db, load, tables]);
  return state;
}

const COURSE_TABLES = ["course_ref", "course", "course_geo"] as const;

export const useSavedCourses = () => useLive(savedCourses, COURSE_TABLES);

export function useCourse(id: string) {
  const load = useCallback((db: Db) => getCourse(db, id), [id]);
  return useLive(load, COURSE_TABLES);
}

const ROUND_TABLES = ["round"] as const;

export const usePlayingRound = () => useLive(playingRound, ROUND_TABLES);

export function useRound(id: string) {
  const load = useCallback((db: Db) => getRound(db, id), [id]);
  return useLive(load, ROUND_TABLES);
}
