// A saved hole flattened into picture coordinates, teed up to play from left to right. Pure.
import { centroid, type Feature, greenEnd, type HoleLine, type LonLat } from "./geo";

export const DRAW_W = 358;
export const DRAW_H = 180;
const PAD = 36; // the flag stands 32 tall and 27 wide
const TILT = (15 * Math.PI) / 180; // the green sits a little higher than the tee

export type Pt = [number, number];
export type HoleDrawing = { line: Pt[]; tee: Pt; flag: Pt; fairways: Pt[][]; greens: Pt[][]; tees: Pt[][]; bunkers: Pt[][]; water: Pt[][] };
type Areas = Record<"fairways" | "greens" | "tees" | "bunkers" | "water", Feature[]>;

/** Null when the hole has no line to draw. `greenId` picks the flag's green, else the line's green end. */
export function holeDrawing(hole: HoleLine & { greenId?: string }, areas: Areas): HoleDrawing | null {
  if (hole.line.length < 2) return null;
  const end = greenEnd(hole, areas.greens);
  const line = end === hole.line[0] ? [...hole.line].reverse() : hole.line;
  const [lon0, lat0] = line[0];
  const shrink = Math.cos((lat0 * Math.PI) / 180);
  const flat = ([lon, lat]: LonLat): Pt => [(lon - lon0) * shrink, lat - lat0];
  const [ex, ey] = flat(line[line.length - 1]);
  const turn = TILT - Math.atan2(ey, ex);
  const turned = (p: LonLat): Pt => {
    const [x, y] = flat(p);
    // y is flipped: pictures count down, latitude counts up
    return [x * Math.cos(turn) - y * Math.sin(turn), -(x * Math.sin(turn) + y * Math.cos(turn))];
  };
  const xs = line.map((p) => turned(p)[0]);
  const ys = line.map((p) => turned(p)[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((DRAW_W - 2 * PAD) / (maxX - minX || 1e-9), (DRAW_H - 2 * PAD) / (maxY - minY || 1e-9));
  const place = (p: LonLat): Pt => {
    const [x, y] = turned(p);
    return [DRAW_W / 2 + (x - (minX + maxX) / 2) * scale, DRAW_H / 2 + (y - (minY + maxY) / 2) * scale];
  };
  // only what reaches into the picture; a course has hundreds of shapes
  const shapes = (fs: Feature[]) =>
    fs
      .map((f) => (f.poly[0] ?? []).map(place))
      .filter((ring) => {
        const x = ring.map((p) => p[0]);
        const y = ring.map((p) => p[1]);
        return ring.length >= 3 && Math.max(...x) > 0 && Math.min(...x) < DRAW_W && Math.max(...y) > 0 && Math.min(...y) < DRAW_H;
      });
  const green = areas.greens.find((g) => g.id === hole.greenId && g.poly[0]?.length >= 3);
  return {
    line: line.map(place),
    tee: place(line[0]),
    flag: place(green ? centroid(green.poly) : line[line.length - 1]),
    fairways: shapes(areas.fairways),
    greens: shapes(areas.greens),
    tees: shapes(areas.tees),
    bunkers: shapes(areas.bunkers),
    water: shapes(areas.water),
  };
}
