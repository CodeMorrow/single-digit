// Calls Overpass for search and save. Public instances are often busy (seen 2026-12-17), so:
// one list of instances, at most 3 tries in all, 2 s then 4 s apart, 60 s for the whole call. Never polls.

import type { LonLat } from '../geo/geo';
import { FetchError, fetchJson } from './fetchJson';
import { checkResponse, parseCourse, parseSearch, saveQuery, searchQuery, type CourseGeo, type CourseHit, type OverpassJson } from './osm';

export const INSTANCES = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const TRIES = 3;
const WAIT_MS = [2000, 4000];
// shortcut: 60 s often ends in "busy" with today's public instances; raise it or self-host if that bites on the course.
const BUDGET_MS = 60_000;
/** The queries say [timeout:50]; the fetch waits a little longer. */
const FETCH_MS = 55_000;
/** Search radius around you or a place (Claude's number). */
export const SEARCH_RADIUS_M = 40_000;

type Deps = { sleep?: (ms: number) => Promise<void>; clock?: () => number };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function overpass(query: string, { sleep = wait, clock = Date.now }: Deps = {}): Promise<OverpassJson> {
  const start = clock();
  let last = new FetchError('busy', 'no try made');
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await sleep(WAIT_MS[i - 1]);
    const left = BUDGET_MS - (clock() - start);
    if (left <= 0) break;
    try {
      const raw = await fetchJson(INSTANCES[i % INSTANCES.length], {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        timeoutMs: Math.min(FETCH_MS, left),
      });
      try {
        return checkResponse(raw);
      } catch (e) {
        // 200 with a timeout or memory remark: the server ran out of room, so it's busy.
        throw new FetchError('busy', String(e));
      }
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      last = e;
      // offline won't change in seconds; a timeout used ~55 s of the 60, so a retry (even on the other instance) would get only the rest
      if (e.kind === 'offline' || e.kind === 'timeout') throw e;
    }
  }
  throw last;
}

export async function searchCourses(center: LonLat, deps?: Deps): Promise<CourseHit[]> {
  return parseSearch(await overpass(searchQuery(center, SEARCH_RADIUS_M), deps));
}

/** Fetches and parses one course. A parse failure is a plain Error (the map data, not the network). */
export async function fetchCourse(hit: CourseHit, onStage?: (stage: 'reading') => void, deps?: Deps): Promise<CourseGeo> {
  const raw = await overpass(saveQuery(hit.bounds), deps);
  onStage?.('reading');
  return parseCourse(raw, hit.refs);
}
