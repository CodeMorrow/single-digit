import {
  bearing,
  centroid,
  distanceM,
  lieAt,
  distanceToLineM,
  distanceYd,
  greenEnd,
  greenFCB,
  greenForHoles,
  pointInPolygon,
  shareInside,
  type Feature,
  type LonLat,
  type Polygon,
} from './geo';

// Made-up shapes near Omaha, placed in metres east/north of an origin.
const O: LonLat = [-96.0, 41.25];
const M_LAT = (Math.PI / 180) * 6371008.8;
const M_LON = M_LAT * Math.cos((O[1] * Math.PI) / 180);
const at = (east: number, north: number): LonLat => [O[0] + east / M_LON, O[1] + north / M_LAT];
const rect = (cx: number, cy: number, w: number, h: number): Polygon => [
  [at(cx - w / 2, cy - h / 2), at(cx + w / 2, cy - h / 2), at(cx + w / 2, cy + h / 2), at(cx - w / 2, cy + h / 2), at(cx - w / 2, cy - h / 2)],
];
const yd = (m: number) => m / 0.9144;

describe('distance and bearing', () => {
  test('one degree of latitude', () => {
    expect(distanceM([0, 0], [0, 1])).toBeCloseTo(111195.08, 1);
    expect(distanceYd([0, 0], [0, 1])).toBeCloseTo(111195.08 / 0.9144, 0);
  });
  test('100 m north and east', () => {
    expect(distanceM(O, at(0, 100))).toBeCloseTo(100, 1);
    expect(distanceM(O, at(100, 0))).toBeCloseTo(100, 1);
  });
  test('compass points', () => {
    expect(bearing(O, at(0, 100))).toBeCloseTo(0, 3);
    expect(bearing(O, at(100, 0))).toBeCloseTo(90, 1);
    expect(bearing(O, at(0, -100))).toBeCloseTo(180, 3);
    expect(bearing(O, at(-100, 0))).toBeCloseTo(270, 1);
  });
});

describe('pointInPolygon', () => {
  const donut: Polygon = [rect(0, 0, 40, 40)[0], rect(0, 0, 10, 10)[0]];
  test('inside, outside, in a hole', () => {
    expect(pointInPolygon(at(15, 0), donut)).toBe(true);
    expect(pointInPolygon(at(30, 0), donut)).toBe(false);
    expect(pointInPolygon(at(0, 0), donut)).toBe(false);
  });
});

describe('greenFCB', () => {
  // 20 m wide, 30 m deep, centred on the origin
  const green = rect(0, 0, 20, 30);

  test('centroid of a rectangle is its middle', () => {
    expect(distanceM(centroid(green), O)).toBeLessThan(0.01);
  });

  test('straight on from 100 m short', () => {
    const r = greenFCB(at(0, -100), green);
    expect(r.center).toBeCloseTo(yd(100), 1);
    expect(r.front).toBeCloseTo(yd(85), 1);
    expect(r.back).toBeCloseTo(yd(115), 1);
  });

  test('off to the side: follows your line, not the hole line', () => {
    const r = greenFCB(at(-60, -80), green); // 100 m away on a 3-4-5 line
    expect(r.center).toBeCloseTo(yd(100), 1);
    // the line enters through the left side (x = -10) at 5/6 of the way and leaves
    // through the right side (x = 10) at 7/6
    expect(r.front).toBeCloseTo(yd(250 / 3), 1);
    expect(r.back).toBeCloseTo(yd(350 / 3), 1);
  });

  test('from the side, the depth is the width', () => {
    const r = greenFCB(at(100, 0), green);
    expect(r.front).toBeCloseTo(yd(90), 1);
    expect(r.back).toBeCloseTo(yd(110), 1);
  });

  test('on the green: center only', () => {
    const r = greenFCB(at(3, 5), green);
    expect(r.front).toBeUndefined();
    expect(r.back).toBeUndefined();
    expect(r.center).toBeGreaterThan(0);
  });

  test('kidney green with 4 crossings uses the first and last', () => {
    // a U open to the south: two 10 m prongs joined at the top; the line from the south crosses 4 edges
    const u: Polygon = [[at(-15, -15), at(-5, -15), at(-5, 5), at(5, 5), at(5, -15), at(15, -15), at(15, 15), at(-15, 15), at(-15, -15)]];
    // centroid: 30×30 square minus the 10×20 notch centred at y = -5 → (0, 10/7)
    const cy = 10 / 7;
    expect(distanceM(centroid(u), at(0, cy))).toBeLessThan(0.01);
    // from (-100, -200) the line crosses: left prong bottom (y=-15), prong's right side (x=-5),
    // notch top (y=5), top edge (y=15): first and last are y=-15 and y=15
    // the centroid is in the notch (off the green), so center is the middle of the two
    const you = at(-100, -200);
    const toC = distanceYd(you, at(0, cy));
    const r = greenFCB(you, u);
    expect(r.front!).toBeCloseTo((185 / (200 + cy)) * toC, 1);
    expect(r.back!).toBeCloseTo((215 / (200 + cy)) * toC, 1);
    expect(r.center).toBeCloseTo((200 / (200 + cy)) * toC, 1);
  });

  test('a ring without a repeated first point is closed the same way', () => {
    const open: Polygon = [green[0].slice(0, 4)];
    const you = at(-100, 0);
    expect(greenFCB(you, open)).toEqual(greenFCB(you, green));
    expect(greenFCB(you, open).front).toBeCloseTo(yd(90), 1);
  });

  test('centroid off the green: center is the middle of the green on your line', () => {
    // U open to the south; from the north the line crosses the top edge (y=15) and the notch top (y=5)
    const u: Polygon = [[at(-15, -15), at(-5, -15), at(-5, 5), at(5, 5), at(5, -15), at(15, -15), at(15, 15), at(-15, 15), at(-15, -15)]];
    const r = greenFCB(at(0, 200), u);
    expect(r.front).toBeCloseTo(yd(185), 1);
    expect(r.back).toBeCloseTo(yd(195), 1);
    expect(r.center).toBeCloseTo(yd(190), 1);
  });

  test('front ≤ center ≤ back from every side', () => {
    const shapes = [green, rect(0, 0, 8, 40), [[at(-15, -15), at(-5, -15), at(-5, 5), at(5, 5), at(5, -15), at(15, -15), at(15, 15), at(-15, 15), at(-15, -15)]] as Polygon];
    for (const shape of shapes) {
      for (let deg = 0; deg < 360; deg += 15) {
        const a = (deg * Math.PI) / 180;
        const r = greenFCB(at(150 * Math.sin(a), 150 * Math.cos(a)), shape);
        expect(r.front!).toBeLessThanOrEqual(r.center);
        expect(r.center).toBeLessThanOrEqual(r.back!);
      }
    }
  });
});

describe('greenForHoles', () => {
  const g = (id: string, cx: number, cy: number, ref?: string): Feature => ({ id, ref, poly: rect(cx, cy, 20, 20) });

  test('a line drawn green→tee still finds its green end', () => {
    const greens = [g('g1', 0, 300)];
    const hole = { id: 'h1', line: [at(0, 300), at(0, 0)] };
    expect(greenEnd(hole, greens)).toEqual(at(0, 300));
    expect(greenForHoles([hole], greens).get('h1')?.id).toBe('g1');
  });

  test('neither end on a green: the last point (OSM draws tee→green)', () => {
    const hole = { id: 'h1', line: [at(0, 30), at(0, 280)] };
    expect(greenEnd(hole, [g('prev', 0, 0), g('mine', 0, 300)])).toEqual(at(0, 280));
  });

  test("a next hole's tee beside this green doesn't flip the ends", () => {
    // only the next hole's tee is mapped, 22 m from this green end
    const greens = [g('prev', 0, 0), g('mine', 0, 300)];
    const hole = { id: 'h2', line: [at(0, 30), at(0, 298)] };
    expect(greenForHoles([hole], greens).get('h2')?.id).toBe('mine');
  });

  test('ref match when the line stops short of any green', () => {
    const greens = [g('g7', 0, 300, '7'), g('g8', 30, 260, '8')];
    const hole = { id: 'h7', ref: '7', line: [at(0, 0), at(0, 260)] };
    expect(greenForHoles([hole], greens).get('h7')?.id).toBe('g7');
  });

  test('nearest unclaimed: a claimed green and a far practice green are skipped', () => {
    const greens = [g('gA', 0, 300), g('gB', 40, 300), g('practice', 200, 300)];
    const h1 = { id: 'h1', line: [at(0, 0), at(0, 300)] }; // ends inside gA
    const h2 = { id: 'h2', line: [at(30, 0), at(25, 300)] }; // ends between gA (closer) and gB, in neither
    const out = greenForHoles([h1, h2], greens);
    expect(out.get('h1')?.id).toBe('gA');
    expect(out.get('h2')?.id).toBe('gB');
  });

  test('a line that stops short: the tee end near the last green is not the green end', () => {
    const greens = [g('prev', 0, 0), g('mine', 0, 300)];
    const hole = { id: 'h2', line: [at(0, 30), at(0, 265)] }; // tee end 20 m from prev, green end 25 m from mine
    expect(greenForHoles([hole], greens).get('h2')?.id).toBe('mine');
  });

  test('repeated refs: the nearest match wins, a far one does not count', () => {
    const near = g('near', 0, 330, '3');
    const far = g('far', 0, 1300, '3');
    const hole = { id: 'h3', ref: '3', line: [at(0, 0), at(0, 250)] }; // 70 m short of near
    expect(greenForHoles([hole], [far, near]).get('h3')?.id).toBe('near');
    expect(greenForHoles([hole], [far]).has('h3')).toBe(false);
  });

  test('bad input is skipped, not thrown', () => {
    const holes = [
      { id: 'empty', line: [] },
      { id: 'ok', line: [at(0, 0), at(0, 300)] },
    ];
    const out = greenForHoles(holes, [{ id: 'broken', poly: [[]] }, g('g1', 0, 300)]);
    expect(out.has('empty')).toBe(false);
    expect(out.get('ok')?.id).toBe('g1');
  });

  test('no green near the end: not mapped', () => {
    const hole = { id: 'h1', line: [at(0, 0), at(0, 300)] };
    expect(greenForHoles([hole], [g('far', 0, 500)]).has('h1')).toBe(false);
  });

  test('a shared double green serves both holes', () => {
    const big: Feature = { id: 'double', poly: rect(0, 300, 60, 20) };
    const holes = [
      { id: 'h1', line: [at(-20, 0), at(-20, 300)] },
      { id: 'h2', line: [at(20, 0), at(20, 300)] },
    ];
    const out = greenForHoles(holes, [big]);
    expect(out.get('h1')?.id).toBe('double');
    expect(out.get('h2')?.id).toBe('double');
  });
});

describe('lines', () => {
  test('distance to a line, including past its end', () => {
    const line = [at(0, 0), at(0, 100)];
    expect(distanceToLineM(at(30, 50), line)).toBeCloseTo(30, 1);
    expect(distanceToLineM(at(0, 140), line)).toBeCloseTo(40, 1);
    expect(distanceToLineM(at(3, 4), [at(0, 0)])).toBeCloseTo(5, 1);
  });

  test('share of a line inside polygons', () => {
    const box = rect(0, 50, 40, 100); // covers y 0..100
    expect(shareInside([at(0, 0), at(0, 100)], [box])).toBeCloseTo(1, 2);
    expect(shareInside([at(0, 50), at(0, 150)], [box])).toBeCloseTo(0.5, 1);
    expect(shareInside([at(100, 0), at(100, 100)], [box])).toBe(0);
  });
});

test('lieAt: green, then bunker, then fairway, else rough', () => {
  const square = (id: string, x: number, s: number): Feature => ({ id, poly: [[[x, 0], [x + s, 0], [x + s, s], [x, s]]] });
  const course = { greens: [square('g', 0, 1)], bunkers: [square('b', 0, 2)], fairways: [square('f', 0, 3)] };
  expect(lieAt([0.5, 0.5], course)).toBe('green');
  expect(lieAt([1.5, 0.5], course)).toBe('bunker');
  expect(lieAt([2.5, 0.5], course)).toBe('fairway');
  expect(lieAt([4, 0.5], course)).toBe('rough');
});
