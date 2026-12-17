// OpenStreetMap through Overpass: build the two queries, parse the JSON. No fetching, no UI.
// Map data © OpenStreetMap contributors, ODbL.

import {
  centroid,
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
  geometry?: Pt[];
  members?: { type: string; ref: number; role: string; geometry?: Pt[] }[];
};
export type OverpassJson = { elements: OsmElement[] };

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

export type CourseGeo = {
  outline: Polygon[];
  /** In play order: 1…n from `ref`, then OSM id. */
  holes: Hole[];
  greens: Feature[];
  tees: Feature[];
  fairways: Feature[];
  bunkers: Feature[];
  water: Feature[];
};

const M_PER_DEG_LAT = 111195;
/** Search, step 3: courses only, with their bounding boxes (`bb` and `center` can't both be asked for). */
export function searchQuery(center: LonLat, radiusM: number): string {
  return `[out:json][timeout:50];nwr["leisure"="golf_course"](around:${Math.round(radiusM)},${center[1]},${center[0]});out tags bb;`;
}

/** Save: every golf feature and course outline in the course's box padded by padM. */
export function saveQuery(b: Bounds, padM = 100): string {
  const dLat = padM / M_PER_DEG_LAT;
  const dLon = dLat / Math.cos((((b.minlat + b.maxlat) / 2) * Math.PI) / 180);
  const bb = [b.minlat - dLat, b.minlon - dLon, b.maxlat + dLat, b.maxlon + dLon].map((v) => v.toFixed(7)).join(',');
  return `[out:json][timeout:50];(nwr["golf"](${bb});nwr["leisure"="golf_course"](${bb}););out geom;`;
}

const NOT_A_COURSE = /mini.?golf|driving range|putt.?putt/i;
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

export function parseSearch(json: OverpassJson): CourseHit[] {
  const hits: CourseHit[] = [];
  for (const el of json.elements) {
    if (el.type === 'node' || !el.bounds || el.tags?.leisure !== 'golf_course') continue;
    const name = el.tags.name;
    if (name && NOT_A_COURSE.test(name)) continue;
    const ref: OsmRef = { osmType: el.type, osmId: el.id };
    const same = name ? hits.find((h) => h.name === name && near(h.bounds, el.bounds!, MERGE_GAP_M)) : undefined;
    const holes = Number(el.tags.holes);
    if (same) {
      same.refs.push(ref);
      same.bounds = union(same.bounds, el.bounds);
    } else {
      hits.push({ name, holesTag: Number.isFinite(holes) && holes > 0 ? holes : undefined, refs: [ref], bounds: el.bounds, center: [0, 0] });
    }
  }
  for (const h of hits) h.center = [(h.bounds.minlon + h.bounds.maxlon) / 2, (h.bounds.minlat + h.bounds.maxlat) / 2];
  return hits;
}

const ll = (p: Pt): LonLat => [p.lon, p.lat];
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
    const ring = (el.geometry ?? []).map(ll);
    return ring.length >= 4 && same(ring[0], ring[ring.length - 1]) ? [[ring]] : [];
  }
  if (el.type !== 'relation') return [];
  const ways = (role: string) => (el.members ?? []).filter((m) => m.type === 'way' && m.role === role && m.geometry).map((m) => m.geometry!.map(ll));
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

/**
 * One course from a save query's JSON. `refs` are the course's own polygons (from the search hit):
 * neighbours in the same box (another course, a driving range) are not part of the outline.
 */
export function parseCourse(json: OverpassJson, refs: OsmRef[]): CourseGeo {
  const els = json.elements;
  const outline = els
    .filter((el) => refs.some((r) => r.osmType === el.type && r.osmId === el.id))
    .flatMap(polygonsOf);
  if (outline.length === 0) throw new Error('course outline not found in the response');
  const inCourse = (p: LonLat) => outline.some((poly) => pointInPolygon(p, poly));

  const holes: Hole[] = els
    .filter((el) => el.type === 'way' && el.tags?.golf === 'hole' && (el.geometry?.length ?? 0) >= 2)
    .map((el) => ({ el, line: el.geometry!.map(ll) }))
    .filter(({ line }) => shareInside(line, outline) > HOLE_INSIDE_SHARE)
    .sort((a, b) => (num(a.el.tags!.ref) ?? Infinity) - (num(b.el.tags!.ref) ?? Infinity) || a.el.id - b.el.id)
    .map(({ el, line }, i) => ({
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
    outline,
    holes,
    greens,
    tees: keep(['tee']),
    fairways: keep(['fairway']),
    bunkers: keep(['bunker']),
    water: keep(['water_hazard', 'lateral_water_hazard']),
  };
}
