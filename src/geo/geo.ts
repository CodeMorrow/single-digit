// Pure geometry on [lon, lat] points (GeoJSON order). No React Native imports.

export type LonLat = [number, number];
export type Ring = LonLat[];
/** First ring is the outline, any further rings are holes (GeoJSON Polygon). */
export type Polygon = Ring[];

const EARTH_M = 6371008.8; // mean radius
export const M_PER_YD = 0.9144;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distanceYd(a: LonLat, b: LonLat): number {
  return distanceM(a, b) / M_PER_YD;
}

/** Initial bearing from a to b, degrees clockwise from north, 0 ≤ result < 360. */
export function bearing(a: LonLat, b: LonLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x =
    Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Even-odd ray cast over every ring, so a point in a hole is outside. */
export function pointInPolygon(p: LonLat, poly: Polygon): boolean {
  let inside = false;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// Flat x/y metres around an origin. shortcut: equirectangular, fine within a few km (one course), not for long distances.
type XY = [number, number];
function toXY(origin: LonLat): (p: LonLat) => XY {
  const kx = rad(1) * EARTH_M * Math.cos(rad(origin[1]));
  const ky = rad(1) * EARTH_M;
  return (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * ky];
}

/** Calls fn for every edge, including the closing one (a repeated last point only adds a zero-length edge). */
function eachEdge(poly: Polygon, fn: (a: LonLat, b: LonLat) => void): void {
  for (const ring of poly) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) fn(ring[j], ring[i]);
}

function segDistance(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Metres from p to the polygon's edge; 0 when p is inside. */
export function distanceToPolygonM(p: LonLat, poly: Polygon): number {
  if (pointInPolygon(p, poly)) return 0;
  const xy = toXY(p);
  let best = Infinity;
  eachEdge(poly, (a, b) => (best = Math.min(best, segDistance([0, 0], xy(a), xy(b)))));
  return best;
}

/** Area centroid of the outline. Holes are ignored (greens rarely have them); greenFCB still counts hole edges as crossings. */
export function centroid(poly: Polygon): LonLat {
  const ring = poly[0];
  const origin = ring[0];
  const xy = toXY(origin);
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = xy(ring[j]);
    const [x1, y1] = xy(ring[i]);
    const cross = x0 * y1 - x1 * y0;
    a2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(a2) < 1e-6) return [ring.reduce((t, p) => t + p[0], 0) / ring.length, ring.reduce((t, p) => t + p[1], 0) / ring.length];
  const kx = rad(1) * EARTH_M * Math.cos(rad(origin[1]));
  const ky = rad(1) * EARTH_M;
  return [origin[0] + cx / (3 * a2) / kx, origin[1] + cy / (3 * a2) / ky];
}

/** greenFCB needs a green whose outline has at least 3 points (greenForHoles only returns such greens). */
export type Fcb = { front?: number; center: number; back?: number };

/**
 * Front, center and back yards along the line from `you` through the green's centroid.
 * Front and back are the first and last places that line crosses the outline, so a kidney
 * green with 4 crossings still gives one of each. On the green: center only.
 * Always front ≤ center ≤ back.
 */
export function greenFCB(you: LonLat, green: Polygon): Fcb {
  const c = centroid(green);
  const center = distanceYd(you, c);
  if (pointInPolygon(you, green)) return { center };
  const xy = toXY(you);
  const d = xy(c);
  const len2 = d[0] * d[0] + d[1] * d[1];
  if (len2 === 0) return { center };
  // t = position along you→centroid as a fraction of that distance (centroid is t = 1)
  const ts: number[] = [];
  eachEdge(green, (p0, p1) => {
    const a = xy(p0);
    const e: XY = [xy(p1)[0] - a[0], xy(p1)[1] - a[1]];
    const den = d[0] * e[1] - d[1] * e[0];
    if (den === 0) return; // edge parallel to the line
    // solve t·d = a + s·e: t along your line (centroid at 1), s along the edge (0..1)
    const t = (a[0] * e[1] - a[1] * e[0]) / den;
    const s = (a[0] * d[1] - a[1] * d[0]) / den;
    if (t > 0 && s >= 0 && s <= 1) ts.push(t);
  });
  if (ts.length === 0) return { front: center, center, back: center };
  const front = Math.min(...ts) * center;
  const back = Math.max(...ts) * center;
  // a concave green's centroid can sit off the green (in a kidney's notch): then center is the middle of the green on your line
  return pointInPolygon(c, green) ? { front, center, back } : { front, center: (front + back) / 2, back };
}

export type HoleLine = { id: string; ref?: string; line: LonLat[] };
export type Feature = { id: string; ref?: string; poly: Polygon };

/** Nearest-unclaimed fallback only looks this far from the green end (Claude's number, check on real courses). */
export const GREEN_SEARCH_M = 50;

function nearest(p: LonLat, fs: Feature[]): { f?: Feature; m: number } {
  let best: { f?: Feature; m: number } = { m: Infinity };
  for (const f of fs) {
    const m = distanceToPolygonM(p, f.poly);
    if (m < best.m) best = { f, m };
  }
  return best;
}

/**
 * Which end of a hole line is at the green. OSM draws hole lines tee→green, so the last point,
 * unless the line was drawn backwards: first point on a green, last point not.
 * Tees aren't used: they're often only partly mapped, and a next hole's tee sits beside this green.
 */
export function greenEnd(hole: HoleLine, greens: Feature[]): LonLat {
  const a = hole.line[0];
  const b = hole.line[hole.line.length - 1];
  const onGreen = (p: LonLat) => greens.some((g) => pointInPolygon(p, g.poly));
  return onGreen(a) && !onGreen(b) ? a : b;
}

/** Ref matches only count this close to the green end: refs repeat on 27-hole and two-loop courses (Claude's number). */
export const REF_SEARCH_M = 100;

const usable = (f: Feature) => f.poly.length > 0 && f.poly[0].length >= 3;

/**
 * The green for each hole, by hole id. Each rule runs for every hole before the next one:
 * (1) the green containing the hole's green end; (2) the nearest green whose ref matches the
 * hole's, within REF_SEARCH_M; (3) the nearest green within GREEN_SEARCH_M that no hole has
 * claimed yet. A shared green may serve two holes through (1) or (2). A hole with no entry,
 * or with no points, is "not mapped". Greens with fewer than 3 points are ignored.
 */
export function greenForHoles(holes: HoleLine[], allGreens: Feature[]): Map<string, Feature> {
  const greens = allGreens.filter(usable);
  const out = new Map<string, Feature>();
  const ends = new Map<string, LonLat>();
  for (const h of holes) if (h.line.length > 0) ends.set(h.id, greenEnd(h, greens));
  const open = () => holes.filter((h) => ends.has(h.id) && !out.has(h.id));
  const claimed = () => new Set([...out.values()].map((g) => g.id));
  for (const h of open()) {
    const g = greens.find((g) => pointInPolygon(ends.get(h.id)!, g.poly));
    if (g) out.set(h.id, g);
  }
  for (const h of open()) {
    if (h.ref === undefined) continue;
    const { f, m } = nearest(ends.get(h.id)!, greens.filter((g) => g.ref === h.ref));
    if (f && m <= REF_SEARCH_M) out.set(h.id, f);
  }
  for (const h of open()) {
    const taken = claimed();
    const { f, m } = nearest(ends.get(h.id)!, greens.filter((g) => !taken.has(g.id)));
    if (f && m <= GREEN_SEARCH_M) out.set(h.id, f);
  }
  return out;
}

/** Metres from p to the nearest point of a line (one point: distance to it). */
export function distanceToLineM(p: LonLat, line: LonLat[]): number {
  if (line.length === 1) return distanceM(p, line[0]);
  const xy = toXY(p);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) best = Math.min(best, segDistance([0, 0], xy(line[i - 1]), xy(line[i])));
  return best;
}

/** Share of a line's length (0..1) inside any of the polygons, sampled every stepM metres. */
export function shareInside(line: LonLat[], polys: Polygon[], stepM = 5): number {
  let total = 0;
  let inside = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = distanceM(a, b);
    const n = Math.max(1, Math.ceil(len / stepM));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n; // midpoint of each piece
      const p: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      total += len / n;
      if (polys.some((poly) => pointInPolygon(p, poly))) inside += len / n;
    }
  }
  return total === 0 ? 0 : inside / total;
}

/** The point `yd` yards from `from` toward `to`, on the straight line (past `to` when yd is larger). */
export function pointAtYd(from: LonLat, to: LonLat, yd: number): LonLat {
  const total = distanceYd(from, to);
  if (total === 0) return from;
  const f = yd / total;
  return [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f];
}

/** Hazards count within this of your line, and the line runs this far past the pin (Claude's number, check on the course). */
export const HAZARD_CORRIDOR_YD = 20;
const EDGE_STEP_M = 2;

export type HazardInput = { id: string; kind: 'bunker' | 'water'; poly: Polygon };
export type HazardOnLine = {
  id: string;
  kind: 'bunker' | 'water';
  side: 'left' | 'right';
  reachYd: number;
  carryYd: number;
  /** Your line crosses it (or you're standing in it): the screen says "in the way" instead of the side. */
  inTheWay: boolean;
};

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const cross = (a: XY, b: XY) => a[0] * b[1] - a[1] * b[0];

/** Where segment a→b crosses segment c→d, as the distance along a→b (metres), or undefined. */
function crossingAt(a: XY, b: XY, c: XY, d: XY): number | undefined {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = cross(r, s);
  if (den === 0) return undefined; // parallel
  const t = cross(sub(c, a), s) / den;
  const u = cross(sub(c, a), r) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t * Math.hypot(r[0], r[1]) : undefined;
}

/**
 * Bunkers and water along the line from you to the pin, nearest reach first (water first on a tie).
 * Only the outer ring is used (islands ignored). A hazard counts when the segment from you to
 * HAZARD_CORRIDOR_YD past the pin crosses it, or any of its edges comes within HAZARD_CORRIDOR_YD
 * of that segment. Reach and carry are the nearest and farthest of its parts inside that corridor,
 * measured along the line and clamped at 0. Dropped: behind you (carry 0), or reach more than
 * HAZARD_CORRIDOR_YD past the pin.
 */
export function hazardsAlong(you: LonLat, pin: LonLat, hazards: HazardInput[]): HazardOnLine[] {
  const xy = toXY(you);
  const p = xy(pin);
  const pinM = Math.hypot(p[0], p[1]);
  if (pinM === 0) return [];
  const u: XY = [p[0] / pinM, p[1] / pinM];
  const corridorM = HAZARD_CORRIDOR_YD * M_PER_YD;
  const endM = pinM + corridorM;
  const end: XY = [u[0] * endM, u[1] * endM];
  const out: HazardOnLine[] = [];
  for (const h of hazards) {
    const ring = h.poly[0];
    if (!ring || ring.length < 3) continue;
    const outer: Polygon = [ring];
    const inside = pointInPolygon(you, outer);
    const along: number[] = inside ? [0] : [];
    let crosses = false;
    eachEdge(outer, (la, lb) => {
      const a = xy(la);
      const b = xy(lb);
      const t = crossingAt([0, 0], end, a, b);
      if (t !== undefined) {
        crosses = true;
        along.push(t);
      }
      // shortcut: samples each edge every EDGE_STEP_M, so reach and carry can be off by up to that much and an edge within ~1 m of the corridor's boundary can be missed; exact clipping if a laser test says it matters.
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / EDGE_STEP_M));
      for (let k = 0; k <= n; k++) {
        const q: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        if (segDistance(q, [0, 0], end) <= corridorM) along.push(q[0] * u[0] + q[1] * u[1]);
      }
    });
    if (along.length === 0) continue;
    const reachM = Math.max(0, Math.min(...along));
    const carryM = Math.max(0, Math.max(...along));
    if (carryM === 0 || reachM > endM) continue;
    const c = xy(centroid(outer));
    out.push({
      id: h.id,
      kind: h.kind,
      side: cross(p, c) > 0 ? 'left' : 'right',
      reachYd: reachM / M_PER_YD,
      carryYd: carryM / M_PER_YD,
      inTheWay: inside || crosses,
    });
  }
  return out.sort((a, b) => a.reachYd - b.reachYd || (a.kind === b.kind ? 0 : a.kind === 'water' ? -1 : 1));
}

/** The end of a hole line that isn't the green end (see greenEnd). */
export function teeEnd(hole: HoleLine, greens: Feature[]): LonLat {
  const g = greenEnd(hole, greens);
  return g === hole.line[0] ? hole.line[hole.line.length - 1] : hole.line[0];
}

/** The hole map's camera: the hole plays up the screen, tee and green both in view. */
export function holeCamera(tee: LonLat, green: LonLat): { center: LonLat; heading: number; altitude: number } {
  // shortcut: altitude = 2.2 × hole length (min 200 m) is a guess at MapKit's field of view; tune it on the phone.
  return {
    center: [(tee[0] + green[0]) / 2, (tee[1] + green[1]) / 2],
    heading: bearing(tee, green),
    altitude: Math.max(200, distanceM(tee, green) * 2.2),
  };
}

/**
 * Where today's front/center/back pin sits: on your line through the green's centroid, as greenFCB
 * measures it. Without a fix, or on the green, the centroid.
 */
export function pinPoint(you: LonLat | undefined, green: Polygon, pin: 'front' | 'center' | 'back'): LonLat {
  const c = centroid(green);
  if (!you || pointInPolygon(you, green)) return c;
  const r = greenFCB(you, green);
  return pointAtYd(you, c, r[pin] ?? r.center);
}

/** The hole moves on within this of the next tee, and a next tee this close to the last green is hand-only (Claude's numbers). */
export const NEXT_TEE_M = 25;

/**
 * The hole you're on after a good fix at `at`: the next hole when you're within NEXT_TEE_M of its tee end,
 * or inside a tee polygon within NEXT_TEE_M of that end; otherwise `current`. Never backwards, never skips,
 * never off the last hole. Off (stays `current`) when the next hole has no line, the current hole has no
 * mapped green polygon, or the next tee end is within NEXT_TEE_M of the current green: those stay by hand.
 */
export function nextHoleAt(
  at: LonLat,
  current: number,
  holes: (HoleLine & { index: number; greenId?: string })[],
  tees: Feature[],
  greens: Feature[],
): number {
  const i = holes.findIndex((h) => h.index === current);
  const next = holes[i + 1];
  const green = greens.find((g) => g.id === holes[i]?.greenId);
  if (!next || next.index !== current + 1 || next.line.length === 0 || !green) return current;
  const tee = teeEnd(next, greens);
  if (distanceToPolygonM(tee, green.poly) <= NEXT_TEE_M) return current;
  const onTee =
    distanceM(at, tee) <= NEXT_TEE_M ||
    tees.some((t) => pointInPolygon(at, t.poly) && distanceToPolygonM(tee, t.poly) <= NEXT_TEE_M);
  return onTee ? next.index : current;
}

/** Height grid numbers (Claude's, check on the course): 10 m spacing, 40 m either side of the hole line, 10 m round the green, nearest sample within 8 m. */
export const HEIGHT_STEP_M = 10;
export const HEIGHT_STRIP_M = 40;
export const HEIGHT_GREEN_PAD_M = 10;
export const HEIGHT_NEAREST_M = 8;

/** North-aligned grid: cell (c, r) sits c·stepM east and r·stepM north of origin; m[r·cols + c] is its height, null when not sampled. */
export type HeightGrid = { origin: LonLat; stepM: number; cols: number; rows: number; m: (number | null)[] };
export type GridShape = Omit<HeightGrid, 'm'>;

function fromXY(origin: LonLat): (x: number, y: number) => LonLat {
  const kx = rad(1) * EARTH_M * Math.cos(rad(origin[1]));
  const ky = rad(1) * EARTH_M;
  return (x, y) => [origin[0] + x / kx, origin[1] + y / ky];
}

/** The grid over a hole and the points to sample: cells within HEIGHT_STRIP_M of the line or HEIGHT_GREEN_PAD_M of the green. null for a hole with no line. */
export function heightGridPoints(line: LonLat[], green?: Polygon): { shape: GridShape; points: { cell: number; at: LonLat }[] } | null {
  if (line.length === 0) return null;
  const all = green ? [...line, ...green[0]] : line;
  const lon0 = Math.min(...all.map((p) => p[0]));
  const lat0 = Math.min(...all.map((p) => p[1]));
  const xy = toXY([lon0, lat0]);
  const far = all.map(xy).reduce((a, p) => [Math.max(a[0], p[0]), Math.max(a[1], p[1])], [0, 0]);
  const origin = fromXY([lon0, lat0])(-HEIGHT_STRIP_M, -HEIGHT_STRIP_M);
  // ceil, not floor: float drift must not drop the last row or column
  const cols = Math.ceil((far[0] + 2 * HEIGHT_STRIP_M) / HEIGHT_STEP_M) + 1;
  const rows = Math.ceil((far[1] + 2 * HEIGHT_STRIP_M) / HEIGHT_STEP_M) + 1;
  const at = fromXY(origin);
  const points: { cell: number; at: LonLat }[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const p = at(c * HEIGHT_STEP_M, r * HEIGHT_STEP_M);
      if (distanceToLineM(p, line) <= HEIGHT_STRIP_M || (green && distanceToPolygonM(p, green) <= HEIGHT_GREEN_PAD_M))
        points.push({ cell: r * cols + c, at: p });
    }
  return { shape: { origin, stepM: HEIGHT_STEP_M, cols, rows }, points };
}

/** Height (m) of the nearest sampled cell within HEIGHT_NEAREST_M of p, else null. Only the 4 corners of p's cell can be that close. */
export function heightAt(grid: HeightGrid, p: LonLat): number | null {
  const [x, y] = toXY(grid.origin)(p);
  const c0 = Math.floor(x / grid.stepM);
  const r0 = Math.floor(y / grid.stepM);
  let best: number | null = null;
  let bestD = HEIGHT_NEAREST_M;
  for (const [c, r] of [[c0, r0], [c0 + 1, r0], [c0, r0 + 1], [c0 + 1, r0 + 1]]) {
    if (c < 0 || c >= grid.cols) continue; // else it wraps to the next row; a row off the grid just reads undefined
    const h = grid.m[r * grid.cols + c];
    const d = Math.hypot(x - c * grid.stepM, y - r * grid.stepM);
    if (h != null && d <= bestD) [best, bestD] = [h, d];
  }
  return best;
}

/** Where a ball at `p` lies, from the map; anything not mapped is rough. */
export function lieAt(p: LonLat, course: { greens: Feature[]; bunkers: Feature[]; fairways: Feature[] }) {
  const on = (fs: Feature[]) => fs.some((f) => pointInPolygon(p, f.poly));
  return on(course.greens) ? 'green' : on(course.bunkers) ? 'bunker' : on(course.fairways) ? 'fairway' : 'rough';
}
