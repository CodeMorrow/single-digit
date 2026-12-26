import { DRAW_H, DRAW_W, holeDrawing } from "./holeDrawing";

const none = { fairways: [], greens: [], tees: [], bunkers: [], water: [] };
const square = (lon: number, lat: number) => ({
  id: `${lon},${lat}`,
  poly: [[[lon - 0.0001, lat - 0.0001], [lon + 0.0001, lat - 0.0001], [lon + 0.0001, lat + 0.0001], [lon - 0.0001, lat + 0.0001]] as [number, number][]],
});

test("tee on the left, green on the right and a little higher, whichever way the hole runs", () => {
  for (const to of [[-96, 41.003], [-96, 40.997], [-96.004, 41], [-95.996, 41]] as [number, number][]) {
    const d = holeDrawing({ id: "h", line: [[-96, 41], to] }, none)!;
    expect(d.tee[0]).toBeLessThan(d.flag[0]);
    expect(d.tee[1]).toBeGreaterThan(d.flag[1]);
    for (const [x, y] of d.line) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(DRAW_W);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(DRAW_H);
    }
  }
});

test("a line drawn green first still starts at the tee; far shapes are left out; no line, no drawing", () => {
  const d = holeDrawing({ id: "h", line: [[-96, 41.003], [-96, 41]] }, { ...none, greens: [square(-96, 41.003)], water: [square(-95, 41)] })!;
  // the green, at the line's first point, has to land under the flag and not under the tee
  const [x, y] = d.greens[0][0];
  expect(Math.hypot(x - d.flag[0], y - d.flag[1])).toBeLessThan(30);
  expect(Math.hypot(x - d.tee[0], y - d.tee[1])).toBeGreaterThan(200);
  expect(d.greens).toHaveLength(1);
  expect(d.water).toHaveLength(0);
  expect(holeDrawing({ id: "h", line: [] }, none)).toBeNull();
});

test("the flag stands on the hole's own green when one is picked", () => {
  const greens = [square(-96, 41.003), square(-96, 41.0028)];
  const line: [number, number][] = [[-96, 41], [-96, 41.003]];
  const picked = holeDrawing({ id: "h", line, greenId: greens[1].id }, { ...none, greens })!;
  expect(picked.flag[0]).toBeLessThan(holeDrawing({ id: "h", line }, { ...none, greens })!.flag[0]);
});
