import { centroid, distanceToLineM, distanceYd, greenFCB, pointInPolygon, type LonLat } from '../geo/geo';
import { checkResponse, parseCourse, withPlaceholderHoles, parseSearch, saveQuery, searchQuery, type OsmElement, type OsmRef, type OverpassJson } from './osm';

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
  test('search asks for courses with their boxes, around a centre rounded to about 1 km', () => {
    expect(searchQuery([-95.93456, 41.25649], 40000)).toBe(
      '[out:json][timeout:50];nwr["leisure"="golf_course"](around:40000,41.26,-95.93);out tags bb;',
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
    expect(geo.tees).toHaveLength(94);
    // the 2 dropped are outside the course and over 30 m from every kept hole
    const kept = new Set(geo.tees.map((t) => t.id));
    const dropped = raw.elements.filter((e) => e.tags?.golf === 'tee' && !kept.has(`way/${e.id}`));
    expect(dropped).toHaveLength(2);
    for (const t of dropped) {
      const ring = t.geometry!.map((p) => [p!.lon, p!.lat] as LonLat);
      expect(geo.outline.some((poly) => pointInPolygon(centroid([ring]), poly))).toBe(false);
      for (const h of geo.holes) expect(Math.min(...ring.map((v) => distanceToLineM(v, h.line)))).toBeGreaterThan(30);
    }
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

// Made-up OSM data, laid out in metres east/north of a point near Omaha.
const O: LonLat = [-96.0, 41.25];
const M_LAT = (Math.PI / 180) * 6371008.8;
const M_LON = M_LAT * Math.cos((O[1] * Math.PI) / 180);
const pt = (east: number, north: number) => ({ lon: O[0] + east / M_LON, lat: O[1] + north / M_LAT });
const box = (w: number, s: number, e: number, n: number) => [pt(w, s), pt(e, s), pt(e, n), pt(w, n), pt(w, s)];
const bounds = (w: number, s: number, e: number, n: number) => ({ minlat: pt(0, s).lat, minlon: pt(w, 0).lon, maxlat: pt(0, n).lat, maxlon: pt(e, 0).lon });
const json = (elements: OsmElement[]) => ({ elements });

describe('bad Overpass answers', () => {
  test('a timed-out query (200 with a remark) is an error, not "no courses"', () => {
    expect(() => parseSearch({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 51 seconds.' })).toThrow('overpass');
  });
  test('a course whose bounds are not all numbers is skipped', () => {
    const course = (id: number, b: object) => ({ type: 'way', id, bounds: b, tags: { leisure: 'golf_course', name: `C${id}` } }) as OsmElement;
    const hits = parseSearch(json([course(1, bounds(0, 0, 100, 100)), course(2, { ...bounds(0, 0, 100, 100), maxlat: null })]));
    expect(hits.map((h) => h.name)).toEqual(['C1']);
  });
  test('no elements at all is an error', () => {
    expect(() => parseSearch({})).toThrow('no elements');
    expect(() => parseCourse(null, [way(1)])).toThrow('no elements');
  });
  test('a harmless remark passes', () => {
    expect(checkResponse({ elements: [], remark: 'note' }).elements).toEqual([]);
  });
});

describe('parseSearch, made up', () => {
  const course = (id: number, w: number, e: number, tags: Record<string, string>): OsmElement => ({
    type: 'way', id, bounds: bounds(w, 0, e, 500), tags: { leisure: 'golf_course', ...tags },
  });
  test('ranges tagged as such are dropped even without a name; unnamed courses stay', () => {
    const hits = parseSearch(json([course(1, 0, 100, { golf: 'driving_range' }), course(2, 500, 600, { golf_course: 'driving_range' }), course(3, 1000, 1500, {})]));
    expect(hits.map((h) => h.refs[0].osmId)).toEqual([3]);
  });
  test('a chain of three pieces merges whatever the order', () => {
    // A–B and B–C are 40 m apart, A–C far apart
    const A = course(1, 0, 500, { name: 'X' });
    const B = course(2, 540, 1000, { name: 'X' });
    const C = course(3, 1040, 1500, { name: 'X', holes: '27' });
    for (const order of [[A, B, C], [A, C, B], [C, A, B]]) {
      const hits = parseSearch(json(order));
      expect(hits).toHaveLength(1);
      expect(hits[0].refs.map((r) => r.osmId).sort()).toEqual([1, 2, 3]);
      expect(hits[0].holesTag).toBe(27);
    }
  });
});

describe('parseCourse, made up', () => {
  const hole = (id: number, ref: string | undefined, e: number, n0: number, n1: number): OsmElement => ({
    type: 'way', id, tags: { golf: 'hole', ...(ref ? { ref } : {}) }, geometry: [pt(e, n0), pt(e, n1)],
  });

  test('a course mapped as a relation: split, reversed outer pieces join; inner rings, null points and empty members are handled', () => {
    const rel: OsmElement = {
      type: 'relation', id: 9, tags: { type: 'multipolygon', leisure: 'golf_course' },
      members: [
        { type: 'way', ref: 1, role: 'outer', geometry: [pt(0, 0), pt(1000, 0), pt(1000, 1000)] },
        { type: 'way', ref: 2, role: 'outer', geometry: [pt(0, 0), pt(0, 1000), pt(1000, 1000)] }, // drawn the other way
        { type: 'way', ref: 3, role: 'inner', geometry: [...box(400, 400, 600, 600).slice(0, 2), null, ...box(400, 400, 600, 600).slice(2)] },
        { type: 'way', ref: 4, role: 'outer' }, // no geometry
      ],
    };
    const geo = parseCourse(json([rel, hole(20, '1', 100, 100, 300)]), [{ osmType: 'relation', osmId: 9 }]);
    expect(geo.outline).toHaveLength(1);
    expect(geo.outline[0]).toHaveLength(2); // outer + the pond-shaped inner ring
    expect(geo.holes).toHaveLength(1);
  });

  test('a relation that is not a multipolygon gives no outline', () => {
    const site: OsmElement = { type: 'relation', id: 9, tags: { type: 'site', leisure: 'golf_course' }, members: [{ type: 'way', ref: 1, role: '', geometry: box(0, 0, 100, 100) }] };
    expect(() => parseCourse(json([site]), [{ osmType: 'relation', osmId: 9 }])).toThrow('course outline');
  });

  test('27 holes: each nine is followed as a loop, not interleaved by ref', () => {
    // nines A, B, C in columns 1 km apart; hole k runs north from 400k to 400k+300; ids interleaved
    const els: OsmElement[] = [{ type: 'way', id: 1, tags: { leisure: 'golf_course' }, geometry: box(-100, 0, 2100, 4000) }];
    let id = 100;
    for (let k = 1; k <= 9; k++) for (const col of [0, 1000, 2000]) els.push(hole(id++, String(k), col, 400 * k, 400 * k + 300));
    const geo = parseCourse(json(els), [way(1)]);
    expect(geo.holes).toHaveLength(27);
    const column = (i: number) => Math.round((geo.holes[i].line[0][0] - O[0]) * M_LON);
    expect([...Array(9)].map((_, i) => column(i))).toEqual(Array(9).fill(0));
    expect([...Array(9)].map((_, i) => column(9 + i))).toEqual(Array(9).fill(1000));
    expect(geo.holes.slice(0, 9).map((h) => h.ref)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  });

  test('long walks (300 m) between holes stay in the loop', () => {
    // nines 2 km apart; hole k runs north from 600k to 600k+300, so each walk to the next tee is 300 m
    const els: OsmElement[] = [{ type: 'way', id: 1, tags: { leisure: 'golf_course' }, geometry: box(-100, 0, 2100, 6000) }];
    let id = 100;
    for (let k = 1; k <= 9; k++) for (const col of [0, 2000]) els.push(hole(id++, String(k), col, 600 * k, 600 * k + 300));
    const geo = parseCourse(json(els), [way(1)]);
    const col = geo.holes.map((h) => (Math.round((h.line[0][0] - O[0]) * M_LON) === 0 ? 'A' : 'B')).join('');
    expect(col).toBe('AAAAAAAAABBBBBBBBB');
  });

  test("a gap in one nine doesn't jump to the other nine", () => {
    // two nines 1 km apart; the first has no hole 5
    const els: OsmElement[] = [{ type: 'way', id: 1, tags: { leisure: 'golf_course' }, geometry: box(-100, 0, 1100, 4000) }];
    let id = 100;
    for (let k = 1; k <= 9; k++) for (const col of [0, 1000]) if (!(col === 0 && k === 5)) els.push(hole(id++, String(k), col, 400 * k, 400 * k + 300));
    const geo = parseCourse(json(els), [way(1)]);
    const label = (i: number) => `${Math.round((geo.holes[i].line[0][0] - O[0]) * M_LON) === 0 ? 'A' : 'B'}${geo.holes[i].ref}`;
    expect(geo.holes.map((_, i) => label(i)).join(' ')).toBe('A1 A2 A3 A4 B1 B2 B3 B4 B5 B6 B7 B8 B9 A6 A7 A8 A9');
  });

  test('holes without a ref go last; a 1-point hole line is ignored', () => {
    const els: OsmElement[] = [
      { type: 'way', id: 1, tags: { leisure: 'golf_course' }, geometry: box(0, 0, 1000, 1000) },
      hole(10, undefined, 100, 100, 300),
      hole(11, '2', 200, 100, 300),
      hole(12, '1', 300, 100, 300),
      { type: 'way', id: 13, tags: { golf: 'hole', ref: '3' }, geometry: [pt(400, 100)] },
    ];
    const geo = parseCourse(json(els), [way(1)]);
    expect(geo.holes.map((h) => h.id)).toEqual(['way/12', 'way/11', 'way/10']);
  });
});

describe('withPlaceholderHoles', () => {
  const greens = [{ id: 'g', poly: [[[0, 0], [1, 0], [1, 1], [0, 0]]] as LonLat[][] }];
  test("n holes from OSM's holes tag, else 18", () => {
    expect(withPlaceholderHoles([], greens, { holes: '9' }).map((h) => h.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(withPlaceholderHoles([], greens, { holes: '27' })).toHaveLength(27);
    expect(withPlaceholderHoles([], greens, { holes: '72' })).toHaveLength(72);
    for (const holes of ['', '0', '-9', '9;18', '9.5', 'nine', '73', '100000']) expect(withPlaceholderHoles([], greens, { holes })).toHaveLength(18);
    expect(withPlaceholderHoles([], greens, {})[17]).toEqual({ id: 'placeholder-18', index: 18, line: [] });
  });
  test('holes with lines, or no greens at all, are left as they are', () => {
    const holes = [{ id: 'h', index: 1, line: [[0, 0], [1, 1]] as LonLat[] }];
    expect(withPlaceholderHoles(holes, greens, { holes: '9' })).toBe(holes);
    expect(withPlaceholderHoles([], [], { holes: '9' })).toEqual([]);
  });
});
