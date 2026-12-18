import { distanceToPolygonM, greenEnd, nextHoleAt, teeEnd, type Feature, type LonLat, type Polygon } from './geo';
import { parseCourse, parseSearch, type OverpassJson } from '../sources/osm';

// Made-up shapes near Omaha, placed in metres east/north of an origin.
const O: LonLat = [-96.0, 41.25];
const M_LAT = (Math.PI / 180) * 6371008.8;
const M_LON = M_LAT * Math.cos((O[1] * Math.PI) / 180);
const at = (east: number, north: number): LonLat => [O[0] + east / M_LON, O[1] + north / M_LAT];
const rect = (cx: number, cy: number, w: number, h: number): Polygon => [
  [at(cx - w / 2, cy - h / 2), at(cx + w / 2, cy - h / 2), at(cx + w / 2, cy + h / 2), at(cx - w / 2, cy + h / 2), at(cx - w / 2, cy - h / 2)],
];

describe('nextHoleAt, made-up holes', () => {
  // hole 1 plays north to a green at 300; hole 2's tee end is 100 m east of it; hole 3's tee end is
  // `gap` m past hole 2's green (y 590..610); hole 4 has no line.
  const course = (gap: number) => {
    const greens: Feature[] = [
      { id: 'g1', poly: rect(0, 300, 20, 20) },
      { id: 'g2', poly: rect(100, 600, 20, 20) },
      { id: 'g3', poly: rect(100, 900, 20, 20) },
    ];
    const holes = [
      { id: 'h1', index: 1, greenId: 'g1', line: [at(0, 0), at(0, 300)] },
      { id: 'h2', index: 2, greenId: 'g2', line: [at(100, 300), at(100, 600)] },
      { id: 'h3', index: 3, greenId: 'g3', line: [at(100, 610 + gap), at(100, 900)] },
      { id: 'h4', index: 4, line: [] },
    ];
    // one tee box 25 m short of hole 2's tee end (y 245..275), one far from any tee end
    const tees: Feature[] = [
      { id: 't2', poly: rect(100, 260, 20, 30) },
      { id: 'far', poly: rect(200, 300, 10, 10) },
    ];
    return { holes, tees, greens };
  };
  const { holes, tees, greens } = course(40);
  const next = (p: LonLat, current: number) => nextHoleAt(p, current, holes, tees, greens);

  test('within 25 m of the next tee end moves you on; farther does not', () => {
    expect(next(at(100, 300), 1)).toBe(2);
    expect(next(at(100, 276), 1)).toBe(2);
    expect(next(at(100, 324), 1)).toBe(2);
    expect(next(at(126, 300), 1)).toBe(1);
  });

  test('inside a tee box within 25 m of the tee end moves you on, even 50 m from the end', () => {
    expect(next(at(100, 250), 1)).toBe(2);
    expect(next(at(200, 300), 1)).toBe(1); // a tee box 95 m away doesn't count
    // a tee box 26 m from the tee end doesn't count either
    expect(nextHoleAt(at(100, 250), 1, holes, [{ id: 't', poly: rect(100, 259, 20, 30) }], greens)).toBe(1);
  });

  test('never backwards, never skips, never off the last hole', () => {
    expect(next(at(100, 300), 2)).toBe(2); // hole 2's own tee
    expect(next(at(100, 650), 1)).toBe(1); // hole 3's tee, from hole 1
    expect(next(at(0, 0), 2)).toBe(2); // hole 1's tee
    expect(nextHoleAt(at(100, 300), 2, holes.slice(0, 2), tees, greens)).toBe(2);
    expect(next(at(100, 300), 9)).toBe(9); // a hole not in the list
    const gap = holes.map((h) => (h.index === 2 ? { ...h, index: 3 } : h)); // 1, 3: no hole 2
    expect(nextHoleAt(at(100, 300), 1, gap, tees, greens)).toBe(1);
  });

  test("a next tee within 25 m of this hole's green is hand-only", () => {
    expect(next(at(100, 650), 2)).toBe(3); // 40 m
    expect(nextHoleAt(at(100, 636), 2, course(26).holes, tees, greens)).toBe(3);
    expect(nextHoleAt(at(100, 635), 2, course(25).holes, tees, greens)).toBe(2);
  });

  test('off when the next hole has no line or this hole has no green polygon', () => {
    expect(next(at(100, 900), 3)).toBe(3); // hole 4 has no line
    const noGreen = holes.map((h) => (h.index === 1 ? { ...h, greenId: undefined } : h));
    expect(nextHoleAt(at(100, 300), 1, noGreen, tees, greens)).toBe(1);
    const goneGreen = holes.map((h) => (h.index === 1 ? { ...h, greenId: 'gone' } : h));
    expect(nextHoleAt(at(100, 300), 1, goneGreen, tees, greens)).toBe(1);
  });
});

describe('nextHoleAt on Miracle Hill', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest loads the JSON fixtures
  const fixture = (name: string): OverpassJson => require(`../../test/fixtures/osm/${name}.json`);
  const refs = parseSearch(fixture('search')).find((h) => h.name === 'Miracle Hill Golf Course')!.refs;
  const { holes, tees, greens } = parseCourse(fixture('miracle-hill'), refs);
  const next = (p: LonLat, current: number) => nextHoleAt(p, current, holes, tees, greens);

  test('18 holes, every one with a line and a green', () => {
    expect(holes.map((h) => h.index)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(holes.every((h) => h.line.length > 1 && greens.some((g) => g.id === h.greenId))).toBe(true);
  });

  test("with current = N-1, N's tee end moves you to N", () => {
    for (const h of holes.slice(1)) expect(next(teeEnd(h, greens), h.index - 1)).toBe(h.index);
  });

  test("no hole's green end moves you on, whatever hole you're on", () => {
    for (const h of holes) for (const c of holes) expect(next(greenEnd(h, greens), c.index)).toBe(c.index);
  });

  test('the last hole never moves, even on the first tee', () => {
    expect(next(teeEnd(holes[0], greens), 18)).toBe(18);
  });

  test('hand-only holes (next tee within 25 m of the green): none on Miracle Hill, the nearest is 35 m', () => {
    const gaps = holes.slice(0, -1).map((h, i) => {
      const green = greens.find((g) => g.id === h.greenId)!;
      return distanceToPolygonM(teeEnd(holes[i + 1], greens), green.poly);
    });
    expect(gaps.filter((m) => m <= 25)).toEqual([]);
    expect(Math.min(...gaps)).toBeCloseTo(35, -0.5);
  });
});
