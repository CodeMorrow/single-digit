import { distanceYd, greenFCB, pointInPolygon } from '../geo/geo';
import { parseCourse, parseSearch, saveQuery, searchQuery, type OsmRef, type OverpassJson } from './osm';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest loads the JSON fixtures; fs would need @types/node
const fixture = (name: string): OverpassJson => require(`../../test/fixtures/osm/${name}.json`);
const hits = parseSearch(fixture('search'));
const hit = (name: string) => {
  const h = hits.find((h) => h.name === name);
  if (!h) throw new Error(`no search hit named ${name}`);
  return h;
};
const way = (osmId: number): OsmRef => ({ osmType: 'way', osmId });

describe('queries', () => {
  test('search asks for courses with their boxes', () => {
    expect(searchQuery([-95.9345, 41.2565], 40000)).toBe(
      '[out:json][timeout:50];nwr["leisure"="golf_course"](around:40000,41.2565,-95.9345);out tags bb;',
    );
  });
  test('save pads the box by about 100 m on every side', () => {
    const q = saveQuery({ minlat: 41, minlon: -96, maxlat: 41.01, maxlon: -95.99 });
    const [s, w, n, e] = q.match(/\(([-\d.,]+)\)/)![1].split(',').map(Number);
    expect(distanceYd([w, s], [w, 41]) * 0.9144).toBeCloseTo(100, 0);
    expect(distanceYd([-96, n], [-96, 41.01]) * 0.9144).toBeCloseTo(100, 0);
    expect(distanceYd([-96, 41], [w, 41]) * 0.9144).toBeCloseTo(100, 0);
    expect(distanceYd([-95.99, 41], [e, 41]) * 0.9144).toBeCloseTo(100, 0);
    expect(q).toContain('nwr["golf"]');
    expect(q).toContain('nwr["leisure"="golf_course"]');
    expect(q).toMatch(/out geom;$/);
  });
});

describe('parseSearch (58 courses around Omaha)', () => {
  test('driving ranges are dropped', () => {
    expect(hits.some((h) => /driving range/i.test(h.name ?? ''))).toBe(false);
    expect(hits.length).toBeLessThan(58);
  });
  test('Champions Run, split in two, becomes one hit', () => {
    const cr = hits.filter((h) => h.name === 'Champions Run Country Club');
    expect(cr).toHaveLength(1);
    expect(cr[0].refs.map((r) => r.osmId).sort()).toEqual([183501579, 183502303]);
  });
  test('the center is inside the box', () => {
    for (const h of hits) {
      expect(h.center[1]).toBeGreaterThanOrEqual(h.bounds.minlat);
      expect(h.center[1]).toBeLessThanOrEqual(h.bounds.maxlat);
    }
  });
});

const courses: [string, string, number][] = [
  ['miracle-hill', 'Miracle Hill Golf Course', 18],
  ['benson-park', 'Benson Park Golf Course', 18],
  ['johnny-goodman', 'Johnny Goodman Golf Course', 18],
  ['champions-run', 'Champions Run Country Club', 18],
];

describe.each(courses)('parseCourse %s', (file, name, holeCount) => {
  const geo = parseCourse(fixture(file), hit(name).refs);

  test(`keeps ${holeCount} holes, numbered 1…${holeCount} by ref`, () => {
    expect(geo.holes).toHaveLength(holeCount);
    expect(geo.holes.map((h) => h.index)).toEqual(geo.holes.map((_, i) => i + 1));
    expect(geo.holes.map((h) => h.ref)).toEqual(geo.holes.map((_, i) => String(i + 1)));
  });

  test('every hole finds its own green, which holds the end of its line', () => {
    const greens = new Map(geo.greens.map((g) => [g.id, g]));
    for (const h of geo.holes) {
      const g = greens.get(h.greenId!);
      expect(g).toBeDefined();
      expect(pointInPolygon(h.line[h.line.length - 1], g!.poly)).toBe(true);
    }
    expect(new Set(geo.holes.map((h) => h.greenId)).size).toBe(holeCount);
  });

  test('from the tee end, front ≤ center ≤ back, and center is about the hole line length', () => {
    const greens = new Map(geo.greens.map((g) => [g.id, g]));
    for (const h of geo.holes) {
      const r = greenFCB(h.line[0], greens.get(h.greenId!)!.poly);
      expect(r.front!).toBeLessThanOrEqual(r.center);
      expect(r.center).toBeLessThanOrEqual(r.back!);
      expect(r.back! - r.front!).toBeGreaterThan(5); // a green is more than 5 yd deep
      expect(r.back! - r.front!).toBeLessThan(80);
      expect(Math.abs(r.center - distanceYd(h.line[0], h.line[h.line.length - 1]))).toBeLessThan(40);
    }
  });

  test('par and yardage agree (par 3 under 260 yd, par 5 over 400)', () => {
    for (const h of geo.holes.filter((h) => h.par)) {
      const yd = distanceYd(h.line[0], h.line[h.line.length - 1]);
      if (h.par === 3) expect(yd).toBeLessThan(260);
      if (h.par === 5) expect(yd).toBeGreaterThan(400);
    }
  });
});

describe('neighbours in the same box', () => {
  test("Miracle Hill: the driving range polygon in the box isn't part of the outline", () => {
    const geo = parseCourse(fixture('miracle-hill'), hit('Miracle Hill Golf Course').refs);
    expect(geo.outline).toHaveLength(1);
  });

  test('Champions Run: features outside the course and away from its holes are dropped', () => {
    const raw = fixture('champions-run');
    const geo = parseCourse(raw, hit('Champions Run Country Club').refs);
    const rawTees = raw.elements.filter((e) => e.tags?.golf === 'tee').length;
    expect(rawTees).toBe(96);
    expect(geo.tees).toHaveLength(94); // the 2 by Eagle Run's stray hole 1
  });

  test("Champions Run: Eagle Run's stray hole 1 is dropped, both halves make the outline", () => {
    const geo = parseCourse(fixture('champions-run'), hit('Champions Run Country Club').refs);
    expect(geo.outline).toHaveLength(2);
    expect(geo.holes.filter((h) => h.ref === '1')).toHaveLength(1);
  });

  test('a multipolygon fairway relation becomes a feature', () => {
    const geo = parseCourse(fixture('benson-park'), hit('Benson Park Golf Course').refs);
    expect(geo.fairways.some((f) => f.id.startsWith('relation/'))).toBe(true);
    expect(geo.fairways.length).toBeGreaterThanOrEqual(18);
  });
});

describe('Field Club: greens, no hole lines', () => {
  const geo = parseCourse(fixture('field-club'), [way(186579161), way(186579720)]);
  test('no holes, so every hole reads as not mapped; the greens are still kept', () => {
    expect(geo.holes).toHaveLength(0);
    expect(geo.greens.length).toBeGreaterThan(0);
  });
});

test('a missing outline is an error, not an empty course', () => {
  expect(() => parseCourse(fixture('miracle-hill'), [way(1)])).toThrow('course outline');
});
