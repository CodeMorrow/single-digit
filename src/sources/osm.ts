// OpenStreetMap through Overpass: build the two queries, parse the JSON. No fetching, no UI.
// Map data © OpenStreetMap contributors, ODbL.

import {
  centroid,
  distanceM,
  distanceToLineM,
  greenForHoles,
  pointInPolygon,
  shareInside,
  type Feature,
  type HoleLine,
  type LonLat,
  type Polygon,
  type Ring,
} from '../geo/geo';

type Pt = { lat: number; lon: number };
type Bounds = { minlat: number; minlon: number; maxlat: number; maxlon: number };
export type OsmElement = {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  bounds?: Bounds;
  geometry?: (Pt | null)[];
  members?: { type: string; ref: number; role: string; geometry?: (Pt | null)[] }[];
};
export type OverpassJson = { elements: OsmElement[]; remark?: string };

export type OsmRef = { osmType: 'way' | 'relation'; osmId: number };

export type CourseHit = {
  name?: string;
  /** OSM's own `holes` tag, when mapped; the real count comes from the saved course. */
  holesTag?: number;
  /** One or more polygons: split courses that share a name and touch are merged. */
  refs: OsmRef[];
  bounds: Bounds;
  center: LonLat;
};

export type Hole = HoleLine & { index: number; par?: number; strokeIndex?: number; greenId?: string };

/**
 * Greens but no hole lines (Field Club): a stand-in list of n holes from OSM's `holes` tag, else 18, each with no line,
 * no green and no par, so the arrows and picker work and every hole reads as not mapped. Run when the course is read,
 * so courses saved before this get it too. Courses with hole lines, or with no greens either, are left as they are.
 */
export function withPlaceholderHoles(holes: Hole[], greens: Feature[], tags: Record<string, string>): Hole[] {
  if (holes.length || !greens.length) return holes;
  const tag = Number(tags.holes);
  // over 72 is a mapping error (big clubs tag 54), not a hole count
  const n = Number.isInteger(tag) && tag > 0 && tag <= 72 ? tag : 18;
  return Array.from({ length: n }, (_, i) => ({ id: `placeholder-${i + 1}`, index: i + 1, line: [] }));
}

export type CourseGeo = {
  /** The course polygons' own OSM tags (name, holes, access...), merged. */
  tags: Record<string, string>;
  outline: Polygon[];
  /** In play order (see playOrder): index 1…n. */
  holes: Hole[];
  greens: Feature[];
  tees: Feature[];
  fairways: Feature[];
  bunkers: Feature[];
  water: Feature[];
};

const M_PER_DEG_LAT = 111195;
/** Search: courses only, with their bounding boxes (`bb` and `center` can't both be asked for).
 * The centre is rounded to 0.01° (about 1 km) so the server isn't told where you stand; results are sorted on the phone. */
export function searchQuery(center: LonLat, radiusM: number): string {
  const [lon, lat] = center.map((v) => v.toFixed(2));
  return `[out:json][timeout:50];nwr["leisure"="golf_course"](around:${Math.round(radiusM)},${lat},${lon});out tags bb;`;
}

/** Save: every golf feature and course outline in the course's box padded by padM. */
export function saveQuery(b: Bounds, padM = 100): string {
  const dLat = padM / M_PER_DEG_LAT;
  const dLon = dLat / Math.cos((((b.minlat + b.maxlat) / 2) * Math.PI) / 180);
  const bb = [b.minlat - dLat, b.minlon - dLon, b.maxlat + dLat, b.maxlon + dLon].map((v) => v.toFixed(7)).join(',');
  return `[out:json][timeout:50];(nwr["golf"](${bb});nwr["leisure"="golf_course"](${bb}););out geom;`;
}

/** Overpass answers HTTP 200 with a `remark` (and partial or no elements) when a query times out or fails. */
export function checkResponse(json: unknown): OverpassJson {
  const j = json as Partial<OverpassJson> | null;
  if (!j || !Array.isArray(j.elements)) throw new Error('overpass: no elements in the response');
  if (j.remark && /error|timed out|timeout|out of memory/i.test(j.remark)) throw new Error(`overpass: ${j.remark}`);
  return j as OverpassJson;
}

const NOT_A_COURSE = /mini.?golf|driving range|putt.?putt/i;
const isRange = (tags: Record<string, string>) =>
  tags.golf === 'driving_range' || tags.golf_course === 'driving_range' || (tags.name !== undefined && NOT_A_COURSE.test(tags.name));
/** Polygons sharing a name merge when their boxes come this close (Claude's number). */
const MERGE_GAP_M = 50;

const union = (a: Bounds, b: Bounds): Bounds => ({
  minlat: Math.min(a.minlat, b.minlat),
  minlon: Math.min(a.minlon, b.minlon),
  maxlat: Math.max(a.maxlat, b.maxlat),
  maxlon: Math.max(a.maxlon, b.maxlon),
});

function near(a: Bounds, b: Bounds, gapM: number): boolean {
  const dLat = gapM / M_PER_DEG_LAT;
  const dLon = dLat / Math.cos((a.minlat * Math.PI) / 180);
  return a.minlat - dLat <= b.maxlat && b.minlat - dLat <= a.maxlat && a.minlon - dLon <= b.maxlon && b.minlon - dLon <= a.maxlon;
}

export function parseSearch(raw: unknown): CourseHit[] {
  const hits: CourseHit[] = [];
  for (const el of checkResponse(raw).elements) {
    if (el.type === 'node' || !el.bounds || el.tags?.leisure !== 'golf_course' || isRange(el.tags)) continue;
    const { minlat, minlon, maxlat, maxlon } = el.bounds;
    if (![minlat, minlon, maxlat, maxlon].every(Number.isFinite)) continue;
    const holes = Number(el.tags.holes);
    hits.push({
      name: el.tags.name,
      holesTag: Number.isFinite(holes) && holes > 0 ? holes : undefined,
      refs: [{ osmType: el.type, osmId: el.id }],
      bounds: el.bounds,
      center: [0, 0],
    });
  }
  // merge pieces sharing a name whose boxes come close, until nothing merges (order-independent)
  for (let merged = true; merged; ) {
    merged = false;
    for (let a = 0; a < hits.length && !merged; a++) {
      for (let b = a + 1; b < hits.length; b++) {
        if (hits[a].name === undefined || hits[a].name !== hits[b].name || !near(hits[a].bounds, hits[b].bounds, MERGE_GAP_M)) continue;
        const [x, y] = [hits[a], hits.splice(b, 1)[0]];
        x.refs.push(...y.refs);
        x.bounds = union(x.bounds, y.bounds);
        x.holesTag ??= y.holesTag;
        merged = true;
        break;
      }
    }
  }
  for (const h of hits) h.center = [(h.bounds.minlon + h.bounds.maxlon) / 2, (h.bounds.minlat + h.bounds.maxlat) / 2];
  return hits;
}

const ll = (p: Pt): LonLat => [p.lon, p.lat];
/** Overpass can put null in a geometry list (a node it couldn't place): skip those points. */
const lls = (g?: (Pt | null)[]): LonLat[] => (g ?? []).filter((p): p is Pt => p != null).map(ll);
const same = (a: LonLat, b: LonLat) => a[0] === b[0] && a[1] === b[1];

/** Joins way pieces end to end into closed rings; pieces that never close are dropped. */
function joinRings(pieces: LonLat[][]): Ring[] {
  const rings: Ring[] = [];
  const open = pieces.filter((p) => p.length >= 2);
  while (open.length) {
    let cur = open.shift()!;
    while (!same(cur[0], cur[cur.length - 1])) {
      const end = cur[cur.length - 1];
      const i = open.findIndex((p) => same(p[0], end) || same(p[p.length - 1], end));
      if (i < 0) break;
      const next = open.splice(i, 1)[0];
      cur = cur.concat((same(next[0], end) ? next : [...next].reverse()).slice(1));
    }
    if (cur.length >= 4 && same(cur[0], cur[cur.length - 1])) rings.push(cur);
  }
  return rings;
}

/** A closed way, or a multipolygon relation's outer rings each with the inner rings inside it. */
function polygonsOf(el: OsmElement): Polygon[] {
  if (el.type === 'way') {
    const ring = lls(el.geometry);
    return ring.length >= 4 && same(ring[0], ring[ring.length - 1]) ? [[ring]] : [];
  }
  if (el.type !== 'relation' || el.tags?.type !== 'multipolygon') return [];
  const ways = (role: string) => (el.members ?? []).filter((m) => m.type === 'way' && m.role === role).map((m) => lls(m.geometry));
  const outers = joinRings([...ways('outer'), ...ways('')]);
  const inners = joinRings(ways('inner'));
  return outers.map((o) => [o, ...inners.filter((r) => pointInPolygon(r[0], [o]))]);
}

const featuresOf = (el: OsmElement): Feature[] =>
  polygonsOf(el).map((poly, k, all) => ({ id: `${el.type}/${el.id}${all.length > 1 ? `#${k}` : ''}`, ref: el.tags?.ref, poly }));

/** A hole keeps its features when most of its line is inside the course (Claude's number: over half). */
const HOLE_INSIDE_SHARE = 0.5;
/** Greens and tees often sit just past a loose outline (Claude's number, check on real courses). */
export const NEAR_HOLE_M = 30;

const num = (v?: string) => (v !== undefined && /^\d+$/.test(v) ? Number(v) : undefined);

type RawHole = { el: OsmElement; line: LonLat[] };
const byRef = (a: RawHole, b: RawHole) => (num(a.el.tags?.ref) ?? Infinity) - (num(b.el.tags?.ref) ?? Infinity) || a.el.id - b.el.id;

/**
 * The next hole's tee is at most this far from the last green; farther ends the loop (Claude's number).
 * shortcut: a fixed limit; a course with longer walks between holes interleaves its loops again, revisit with real 27-hole data.
 */
const LOOP_HOP_M = 400;

/**
 * Play order. Unique refs: by ref, unnumbered holes last. Repeated refs (27 holes, two loops):
 * from the lowest-ref hole left, follow the loop to the next ref whose tee end is nearest this
 * green end (within LOOP_HOP_M), then start again from the lowest-ref hole left.
 */
function playOrder(raw: RawHole[]): RawHole[] {
  const sorted = [...raw].sort(byRef);
  const refs = sorted.map((h) => num(h.el.tags?.ref)).filter((r): r is number => r !== undefined);
  if (new Set(refs).size === refs.length) return sorted;
  const left = [...sorted];
  const out: RawHole[] = [];
  while (left.length) {
    let cur = left.shift()!;
    out.push(cur);
    for (;;) {
      const ref = num(cur.el.tags?.ref);
      const end = cur.line[cur.line.length - 1];
      const hop = (h: RawHole) => distanceM(end, h.line[0]);
      const cands = left.filter((h) => ref !== undefined && num(h.el.tags?.ref) === ref + 1 && hop(h) <= LOOP_HOP_M);
      if (cands.length === 0) break;
      cur = cands.reduce((a, b) => (hop(a) <= hop(b) ? a : b));
      left.splice(left.indexOf(cur), 1);
      out.push(cur);
    }
  }
  return out;
}

/**
 * One course from a save query's JSON. `refs` are the course's own polygons (from the search hit):
 * neighbours in the same box (another course, a driving range) are not part of the outline.
 */
export function parseCourse(raw: unknown, refs: OsmRef[]): CourseGeo {
  const els = checkResponse(raw).elements;
  const own = els.filter((el) => refs.some((r) => r.osmType === el.type && r.osmId === el.id));
  const outline = own.flatMap(polygonsOf);
  if (outline.length === 0) throw new Error('course outline not found in the response, or not closed');
  const inCourse = (p: LonLat) => outline.some((poly) => pointInPolygon(p, poly));

  const holes: Hole[] = playOrder(
    els
      .filter((el) => el.type === 'way' && el.tags?.golf === 'hole')
      .map((el) => ({ el, line: lls(el.geometry) }))
      .filter(({ line }) => line.length >= 2 && shareInside(line, outline) > HOLE_INSIDE_SHARE),
  ).map(({ el, line }, i) => ({
      id: `way/${el.id}`,
      index: i + 1,
      ref: el.tags!.ref,
      par: num(el.tags!.par),
      strokeIndex: num(el.tags!.handicap),
      line,
    }));

  const nearAHole = (poly: Polygon) =>
    holes.some((h) => pointInPolygon(h.line[h.line.length - 1], poly) || pointInPolygon(h.line[0], poly) || poly[0].some((v) => distanceToLineM(v, h.line) <= NEAR_HOLE_M));
  const keep = (golf: string[]) =>
    els
      .filter((el) => el.tags?.golf !== undefined && golf.includes(el.tags.golf))
      .flatMap(featuresOf)
      .filter((f) => inCourse(centroid(f.poly)) || nearAHole(f.poly));

  const greens = keep(['green']);
  const byHole = greenForHoles(holes, greens);
  for (const h of holes) h.greenId = byHole.get(h.id)?.id;

  return {
    tags: Object.assign({}, ...own.map((el) => el.tags ?? {})),
    outline,
    holes,
    greens,
    tees: keep(['tee']),
    fairways: keep(['fairway']),
    bunkers: keep(['bunker']),
    water: keep(['water_hazard', 'lateral_water_hazard']),
  };
}
