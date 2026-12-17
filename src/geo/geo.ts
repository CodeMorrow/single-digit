// Pure geometry on [lon, lat] points (GeoJSON order). No React Native imports.

export type LonLat = [number, number];
export type Ring = LonLat[];
/** First ring is the outline, any further rings are holes (GeoJSON Polygon). */
export type Polygon = Ring[];

const EARTH_M = 6371008.8; // mean radius
const M_PER_YD = 0.9144;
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
