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
  for (const ring of poly) {
    for (let i = 1; i < ring.length; i++) best = Math.min(best, segDistance([0, 0], xy(ring[i - 1]), xy(ring[i])));
  }
  return best;
}

/** Area centroid of the outline (holes ignored: greens rarely have them). */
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
  if (a2 === 0) return origin;
  const kx = rad(1) * EARTH_M * Math.cos(rad(origin[1]));
  const ky = rad(1) * EARTH_M;
  return [origin[0] + cx / (3 * a2) / kx, origin[1] + cy / (3 * a2) / ky];
}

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
  for (const ring of green) {
    for (let i = 1; i < ring.length; i++) {
      const a = xy(ring[i - 1]);
      const b = xy(ring[i]);
      const e: XY = [b[0] - a[0], b[1] - a[1]];
      const den = d[0] * e[1] - d[1] * e[0];
      if (den === 0) continue; // edge parallel to the line
      const t = (a[0] * e[1] - a[1] * e[0]) / den;
      const s = (a[0] * d[1] - a[1] * d[0]) / den;
      if (t > 0 && s >= 0 && s <= 1) ts.push(t);
    }
  }
  if (ts.length === 0) return { front: center, center, back: center };
  return { front: Math.min(Math.min(...ts) * center, center), center, back: Math.max(Math.max(...ts) * center, center) };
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

/** Which end of a hole line is at the green: a line can be drawn tee→green or green→tee. */
export function greenEnd(hole: HoleLine, greens: Feature[], tees: Feature[]): LonLat {
  const a = hole.line[0];
  const b = hole.line[hole.line.length - 1];
  const ga = nearest(a, greens).m;
  const gb = nearest(b, greens).m;
  if (ga !== gb) return ga < gb ? a : b;
  // tie (both ends on greens, or no greens): the end nearer a tee is the tee end
  return nearest(a, tees).m <= nearest(b, tees).m ? b : a;
}

/**
 * The green for each hole, by hole id. Per hole: (1) the green containing its green end;
 * (2) else a green whose ref matches the hole's; (3) else the nearest green within
 * GREEN_SEARCH_M that no other hole has claimed. A shared green may serve two holes
 * through (1) or (2). A hole with no entry is "not mapped".
 */
export function greenForHoles(holes: HoleLine[], greens: Feature[], tees: Feature[]): Map<string, Feature> {
  const out = new Map<string, Feature>();
  const claimed = new Set<string>();
  const ends = new Map(holes.map((h) => [h.id, greenEnd(h, greens, tees)]));
  for (const h of holes) {
    const end = ends.get(h.id)!;
    const g =
      greens.find((g) => pointInPolygon(end, g.poly)) ??
      (h.ref !== undefined ? greens.find((g) => g.ref === h.ref) : undefined);
    if (g) {
      out.set(h.id, g);
      claimed.add(g.id);
    }
  }
  for (const h of holes) {
    if (out.has(h.id)) continue;
    const { f, m } = nearest(ends.get(h.id)!, greens.filter((g) => !claimed.has(g.id)));
    if (f && m <= GREEN_SEARCH_M) {
      out.set(h.id, f);
      claimed.add(f.id);
    }
  }
  return out;
}
