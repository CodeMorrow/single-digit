import { distanceM, distanceToLineM, distanceToPolygonM, heightAt, heightGridPoints, type HeightGrid, type LonLat, type Polygon } from './geo';

// Same made-up frame as geo.test.ts: metres east/north of an origin near Omaha.
const O: LonLat = [-96.0, 41.25];
const M_LAT = (Math.PI / 180) * 6371008.8;
const M_LON = M_LAT * Math.cos((O[1] * Math.PI) / 180);
const at = (east: number, north: number): LonLat => [O[0] + east / M_LON, O[1] + north / M_LAT];
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => [[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]];

const STRAIGHT = [at(0, 0), at(0, 300)]; // 300 m par 4, due north
const DOGLEG = [at(0, 0), at(0, 250), at(150, 400)]; // 250 m north, then 212 m north-east
const GREEN = rect(140, 390, 215, 465); // around the dogleg's end, reaching past the strip's box

// Every grid node of the shape, to check what was left out.
function allNodes(g: NonNullable<ReturnType<typeof heightGridPoints>>) {
  const out: { cell: number; at: LonLat }[] = [];
  const kx = M_LAT * Math.cos((g.shape.origin[1] * Math.PI) / 180);
  for (let r = 0; r < g.shape.rows; r++)
    for (let c = 0; c < g.shape.cols; c++)
      out.push({ cell: r * g.shape.cols + c, at: [g.shape.origin[0] + (c * 10) / kx, g.shape.origin[1] + (r * 10) / M_LAT] });
  return out;
}

test('no line, no points', () => {
  expect(heightGridPoints([])).toBeNull();
});

test('straight hole: a 10 m grid, the 40 m strip and nothing else', () => {
  const g = heightGridPoints(STRAIGHT)!;
  expect(g.shape.stepM).toBe(10);
  // 31 full rows of 9 plus 20 nodes in each round end = 319 on paper; nodes exactly 40 m out can fall either way
  expect(g.points.length).toBeGreaterThanOrEqual(310);
  expect(g.points.length).toBeLessThanOrEqual(319);
  // the box reaches 40 m past the line both ways: 9 columns and 39 rows, or one more where float drift lands just over
  expect(g.shape.cols).toBeGreaterThanOrEqual(9);
  expect(g.shape.cols).toBeLessThanOrEqual(10);
  expect(g.shape.rows).toBeGreaterThanOrEqual(39);
  expect(g.shape.rows).toBeLessThanOrEqual(40);
  expect(distanceM(g.shape.origin, at(-40, -40))).toBeLessThan(0.01);
  const kept = new Set(g.points.map((p) => p.cell));
  for (const n of allNodes(g)) {
    const d = distanceToLineM(n.at, STRAIGHT);
    if (d < 39.99) expect(kept.has(n.cell)).toBe(true);
    if (d > 40.01) expect(kept.has(n.cell)).toBe(false);
  }
  // points sit on their cells
  for (const p of g.points) expect(distanceM(p.at, allNodes(g)[p.cell].at)).toBeLessThan(0.01);
});

test('dogleg hole with its green: strip plus 10 m round the green', () => {
  const plain = heightGridPoints(DOGLEG)!;
  const g = heightGridPoints(DOGLEG, GREEN)!;
  // about 300–500 points a hole, under the 1,000 a request
  expect(plain.points.length).toBeGreaterThan(300);
  expect(g.points.length).toBeGreaterThan(plain.points.length);
  expect(g.points.length).toBeLessThan(500);
  const kept = new Set(g.points.map((p) => p.cell));
  for (const n of allNodes(g)) {
    const inStrip = distanceToLineM(n.at, DOGLEG);
    const nearGreen = distanceToPolygonM(n.at, GREEN);
    if (inStrip < 39.99 || nearGreen < 9.99) expect(kept.has(n.cell)).toBe(true);
    if (inStrip > 40.01 && nearGreen > 10.01) expect(kept.has(n.cell)).toBe(false);
  }
  // a node by the green's far corner (215, 465) is out of the strip: in only because of the green
  const corner = g.points.find((p) => distanceM(p.at, at(215, 465)) < 7.1)!;
  expect(corner).toBeDefined();
  expect(plain.points.some((p) => p.cell === corner.cell)).toBe(false);
});

// A 3 × 3 grid at O, 10 m apart; heights 100 + cell number, the middle not sampled.
const GRID: HeightGrid = { origin: O, stepM: 10, cols: 3, rows: 3, m: [100, 101, 102, 103, null, 105, 106, 107, 108] };

test('heightAt: the nearest sample within 8 m', () => {
  expect(heightAt(GRID, at(0, 0))).toBe(100);
  expect(heightAt(GRID, at(20, 20))).toBe(108);
  expect(heightAt(GRID, at(13, 1))).toBe(101); // 3.2 m from cell 1, 7.1 from cell 2
  expect(heightAt(GRID, at(16, 19))).toBe(108); // 4.1 m from cell 8, beats cell 7 at 6.1
  expect(heightAt(GRID, at(7, 0))).toBe(101); // the nearest is the one 3 m off, not 7
});

test('heightAt: 7 m off counts, 9 m off does not', () => {
  expect(heightAt(GRID, at(0, -7))).toBe(100);
  expect(heightAt(GRID, at(0, -9))).toBeNull();
  expect(heightAt(GRID, at(0, -7.9))).toBe(100);
  expect(heightAt(GRID, at(0, -8.1))).toBeNull();
  expect(heightAt(GRID, at(27, 20))).toBe(108);
  expect(heightAt(GRID, at(29, 20))).toBeNull();
  expect(heightAt(GRID, at(10, 27))).toBe(107);
  expect(heightAt(GRID, at(10, 29))).toBeNull();
  expect(heightAt(GRID, at(-500, 0))).toBeNull();
  // just off the left or right edge: the nearest is on this row, never the next row's end
  expect(heightAt(GRID, at(-7, 10))).toBe(103);
  expect(heightAt(GRID, at(27, 10))).toBe(105);
  expect(heightAt(GRID, at(10, -7))).toBe(101);
});

test('heightAt: skips nulls for the next sample within 8 m, else null', () => {
  expect(heightAt(GRID, at(10, 10))).toBeNull(); // 10 m from every sample
  expect(heightAt(GRID, at(15, 12))).toBe(105); // null cell 4 at 5.4, cell 5 at 5.4 → 105
  expect(heightAt(GRID, at(12, 15))).toBe(107); // null cell 4 at 5.4, cell 7 at 5.4 → 107
  const none: HeightGrid = { ...GRID, m: GRID.m.map(() => null) };
  expect(heightAt(none, at(0, 0))).toBeNull();
});
