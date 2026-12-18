import { distanceToPolygonM, distanceYd, greenFCB, hazardsAlong, holeCamera, pinPoint, pointAtYd, teeEnd, distanceM, type HazardInput, type LonLat, type Polygon } from './geo';

// Same made-up frame as geo.test.ts: metres east/north of an origin near Omaha.
const O: LonLat = [-96.0, 41.25];
const M_LAT = (Math.PI / 180) * 6371008.8;
const M_LON = M_LAT * Math.cos((O[1] * Math.PI) / 180);
const at = (east: number, north: number): LonLat => [O[0] + east / M_LON, O[1] + north / M_LAT];
const box = (x0: number, y0: number, x1: number, y1: number): LonLat[] => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)];
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => [box(x0, y0, x1, y1)];
const yd = (m: number) => m / 0.9144;
const bunker = (id: string, poly: Polygon): HazardInput => ({ id, kind: 'bunker', poly });

// You at the origin, pin 200 m straight north; the line runs on to 200 m + 20 yd.
const YOU = at(0, 0);
const PIN = at(0, 200);
const one = (h: HazardInput) => hazardsAlong(YOU, PIN, [h]);
const SAMPLE = yd(2.1); // edges are sampled every 2 m

test('pointAtYd walks the straight line', () => {
  expect(distanceM(pointAtYd(YOU, PIN, yd(50)), at(0, 50))).toBeLessThan(0.01);
  expect(distanceM(pointAtYd(YOU, PIN, yd(250)), at(0, 250))).toBeLessThan(0.01);
  expect(pointAtYd(YOU, YOU, 10)).toEqual(YOU);
});

test('a bunker straddling the line is in the way', () => {
  const [h] = one(bunker('b', rect(-10, 95, 10, 105)));
  expect(h.inTheWay).toBe(true);
  expect(h.reachYd).toBeCloseTo(yd(95), 1);
  expect(h.carryYd).toBeCloseTo(yd(105), 1);
});

test('a bunker 15 m to the right counts, one 20 m away does not', () => {
  const [h] = one(bunker('b', rect(15, 115, 25, 125)));
  expect(h).toMatchObject({ side: 'right', inTheWay: false });
  expect(h.reachYd).toBeCloseTo(yd(115), 1);
  expect(h.carryYd).toBeCloseTo(yd(125), 1);
  expect(one(bunker('far', rect(20, 115, 30, 125)))).toEqual([]);
  expect(one(bunker('l', rect(-25, 115, -15, 125)))[0].side).toBe('left');
});

test('only a long edge near the line: reach and carry from the part inside the corridor', () => {
  // every corner is outside the corridor; the edge at x = 15 runs past the whole line
  const [h] = one(bunker('b', rect(15, -100, 40, 400)));
  const corridor = 20 * 0.9144;
  const carry = 200 + corridor + Math.sqrt(corridor ** 2 - 15 ** 2);
  expect(h).toMatchObject({ side: 'right', inTheWay: false, reachYd: 0 });
  expect(Math.abs(h.carryYd - yd(carry))).toBeLessThan(SAMPLE);
});

test('a bunker behind you is dropped', () => {
  expect(one(bunker('b', rect(-5, -20, 5, -10)))).toEqual([]);
});

test('past the pin: 15 yd stays, 30 yd is dropped', () => {
  const past = (y: number) => rect(-5, 200 + y * 0.9144, 5, 200 + y * 0.9144 + 4);
  expect(one(bunker('b15', past(15)))).toHaveLength(1);
  expect(one(bunker('b30', past(30)))).toEqual([]);  expect(one(bunker('b19', past(19)))).toHaveLength(1);
  expect(one(bunker('b21', past(21)))).toEqual([]);
});

test('near the far end of the line only (past its round end): still counts', () => {
  const [h] = one(bunker('b', rect(10, 216, 14, 226)));
  expect(h).toMatchObject({ side: 'right', inTheWay: false });
  expect(h.reachYd).toBeCloseTo(yd(216), 1);
});

test('a pin on top of you, or a ring under 3 points: nothing', () => {
  expect(hazardsAlong(YOU, YOU, [bunker('b', rect(-10, 95, 10, 105))])).toEqual([]);
  expect(one(bunker('b', [[at(0, 100), at(1, 100)]]))).toEqual([]);
});

test('standing in a bunker: reach 0, in the way', () => {
  const [h] = one(bunker('b', rect(-5, -5, 5, 5)));
  expect(h).toMatchObject({ reachYd: 0, inTheWay: true });
  expect(h.carryYd).toBeCloseTo(yd(5), 1);
});

test('water and a bunker at the same reach: water first', () => {
  const list = hazardsAlong(YOU, PIN, [bunker('b', rect(-14, 95, -10, 105)), { id: 'w', kind: 'water', poly: rect(10, 95, 14, 105) }]);
  expect(list.map((h) => h.id)).toEqual(['w', 'b']);
  expect(list.map((h) => h.side)).toEqual(['right', 'left']);
});

test('water with an island under the line: the outer ring decides', () => {
  const [h] = one({ id: 'w', kind: 'water', poly: [box(-30, 80, 30, 120), box(-5, 95, 5, 105)] });
  expect(h.inTheWay).toBe(true);
  expect(h.reachYd).toBeCloseTo(yd(80), 1);
  expect(h.carryYd).toBeCloseTo(yd(120), 1);
});

test('a lake that wraps around: its far arms are outside the corridor and do not count', () => {
  const ring = [at(-80, 100), at(80, 100), at(80, 400), at(60, 400), at(60, 110), at(-60, 110), at(-60, 400), at(-80, 400), at(-80, 100)];
  const [h] = one({ id: 'w', kind: 'water', poly: [ring] });
  expect(h.inTheWay).toBe(true);
  expect(h.reachYd).toBeCloseTo(yd(100), 1);
  expect(h.carryYd).toBeCloseTo(yd(110), 1);
});

describe('hole map helpers', () => {
  const green = rect(-10, 190, 10, 210);
  test('teeEnd is the other end, for lines drawn either way', () => {
    const greens = [{ id: 'g', poly: green }];
    expect(teeEnd({ id: 'h', line: [YOU, at(0, 200)] }, greens)).toEqual(YOU);
    expect(teeEnd({ id: 'h', line: [at(0, 200), YOU] }, greens)).toEqual(YOU);
  });
  test('holeCamera: hole north means heading 0, centered between tee and green', () => {
    const cam = holeCamera(YOU, at(0, 200));
    expect(cam.heading).toBeCloseTo(0, 3);
    expect(distanceM(cam.center, at(0, 100))).toBeLessThan(0.01);
    expect(cam.altitude).toBeCloseTo(440, 0);
    expect(holeCamera(YOU, at(0, 20)).altitude).toBe(200);
    expect(holeCamera(YOU, at(200, 0)).heading).toBeCloseTo(90, 1);
  });
  test('pinPoint: front and back sit on the green edge on your line, center on the centroid', () => {
    expect(distanceM(pinPoint(YOU, green, 'front'), at(0, 190))).toBeLessThan(0.05);
    expect(distanceM(pinPoint(YOU, green, 'back'), at(0, 210))).toBeLessThan(0.05);
    expect(distanceM(pinPoint(YOU, green, 'center'), at(0, 200))).toBeLessThan(0.05);
    expect(distanceM(pinPoint(undefined, green, 'front'), at(0, 200))).toBeLessThan(0.05);
    expect(distanceM(pinPoint(at(0, 195), green, 'back'), at(0, 200))).toBeLessThan(0.05);
  });
  test('pinPoint from off to the side: front and back on your line, at greenFCB distances', () => {
    const you = at(60, 0);
    const r = greenFCB(you, green);
    for (const p of ['front', 'back'] as const) {
      const pt = pinPoint(you, green, p);
      expect(distanceYd(you, pt)).toBeCloseTo(r[p]!, 1);
      expect(distanceToPolygonM(pt, green)).toBeLessThan(0.05); // on the edge
    }
  });
});
