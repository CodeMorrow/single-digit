import { suggestClub } from '../golf/clubs';
import { centroid, distanceM, greenFCB, heightGridPoints, pinPoint, teeEnd, type Feature, type HeightGrid, type LonLat, type Polygon } from '../geo/geo';
import type { Club } from '../golf/clubs';
import { parseCourse, parseSearch, withPlaceholderHoles, type OverpassJson } from '../sources/osm';
import { autoHoleTo, canAutoChange, clubTarget, hazardLabel, hazardText, hazardsInPlay, heightsFt, holeGreen, playsLikeShown, pointYards, roundYards, type Fix, type RoundYards } from './yards';

// Made-up course near Omaha, in metres east/north of an origin.
const O: LonLat = [-96.0, 41.25];
const M_LAT = (Math.PI / 180) * 6371008.8;
const M_LON = M_LAT * Math.cos((O[1] * Math.PI) / 180);
const at = (east: number, north: number): LonLat => [O[0] + east / M_LON, O[1] + north / M_LAT];
const rect = (cx: number, cy: number, w: number, h: number): Polygon => [
  [at(cx - w / 2, cy - h / 2), at(cx + w / 2, cy - h / 2), at(cx + w / 2, cy + h / 2), at(cx - w / 2, cy + h / 2), at(cx - w / 2, cy - h / 2)],
];
const yd = (m: number) => Math.round(m / 0.9144);

const outline = [rect(0, 0, 400, 800)]; // the course: x ±200, y ±400
const green = rect(0, 0, 20, 30); // y -15..15
const NOW = 1_800_000_000_000;
const fix = (east: number, north: number, accuracyM: number | null = 5, ageMs = 1000): Fix => ({ at: at(east, north), accuracyM, time: NOW - ageMs });
const base = { now: NOW, precise: true, outline, green, pin: 'center' as const };

test('no fix yet', () => {
  expect(roundYards({ ...base, fix: null })).toEqual({ kind: 'noFix' });
});

test('a good fix 100 m short: whole yards, center to pin', () => {
  expect(roundYards({ ...base, fix: fix(0, -100) })).toEqual({
    kind: 'yards', front: yd(85), center: yd(100), back: yd(115), toPin: yd(100), onGreen: false, source: 'polygon', stale: false,
  });
});

test('the picked pin sets the big number', () => {
  expect(roundYards({ ...base, pin: 'front', fix: fix(0, -100) })).toMatchObject({ toPin: yd(85) });
  expect(roundYards({ ...base, pin: 'back', fix: fix(0, -100) })).toMatchObject({ toPin: yd(115) });
});

test('on the green: center only, whatever pin was picked', () => {
  const r = roundYards({ ...base, pin: 'back', fix: fix(2, 5) });
  expect(r.kind).toBe('yards');
  expect(r).toMatchObject({ onGreen: true, front: undefined, back: undefined });
  expect((r as { toPin: number; center: number }).toPin).toBe((r as { center: number }).center);
});

describe('weak GPS', () => {
  test('12 m is still good, 13 m is weak with ± in yards', () => {
    expect(roundYards({ ...base, fix: fix(0, -100, 12) })).not.toHaveProperty('weak');
    expect(roundYards({ ...base, fix: fix(0, -100, 13) })).toMatchObject({ weak: { plusMinusYd: yd(13) } });
  });
  test('unknown or invalid accuracy is weak, with no ± number', () => {
    expect(roundYards({ ...base, fix: fix(0, -100, null) })).toMatchObject({ weak: { plusMinusYd: undefined } });
    expect(roundYards({ ...base, fix: fix(0, -100, -1) })).toMatchObject({ weak: { plusMinusYd: undefined } });
  });
  test('Precise Location off is weak even with a small accuracy number', () => {
    expect(roundYards({ ...base, precise: false, fix: fix(0, -100, 5) })).toMatchObject({ weak: { plusMinusYd: yd(5) } });
  });
  test('weak still shows the yards', () => {
    expect(roundYards({ ...base, fix: fix(0, -100, 30) })).toMatchObject({ kind: 'yards', center: yd(100) });
  });
});

test('stale: older than 10 s', () => {
  expect(roundYards({ ...base, fix: fix(0, -100, 5, 10_000) })).toMatchObject({ stale: false });
  expect(roundYards({ ...base, fix: fix(0, -100, 5, 10_001) })).toMatchObject({ stale: true });
});

describe('away from the course', () => {
  test('more than a mile outside the outline: miles, no yards', () => {
    // 10,000 m north of the origin = 9,600 m past the outline's top edge ≈ 5.97 mi
    expect(roundYards({ ...base, fix: fix(0, 10_000) })).toEqual({ kind: 'away', miles: 6 });
  });
  test('just outside (the parking lot) still gets yards', () => {
    expect(roundYards({ ...base, fix: fix(0, -1000) })).toMatchObject({ kind: 'yards' });
  });
  test('away wins over not mapped', () => {
    expect(roundYards({ ...base, green: undefined, fix: fix(0, 10_000) })).toMatchObject({ kind: 'away' });
  });
});

test('hole not mapped', () => {
  expect(roundYards({ ...base, green: undefined, fix: fix(0, -100) })).toEqual({ kind: 'notMapped' });
});

describe('odd input', () => {
  test('12.001 m is weak; Infinity and NaN accuracy are unknown (no ± number)', () => {
    expect(roundYards({ ...base, fix: fix(0, -100, 12.001) })).toMatchObject({ weak: { plusMinusYd: yd(12.001) } });
    expect(roundYards({ ...base, fix: fix(0, -100, Infinity) })).toMatchObject({ weak: { plusMinusYd: undefined } });
    expect(roundYards({ ...base, fix: fix(0, -100, NaN) })).toMatchObject({ weak: { plusMinusYd: undefined } });
  });
  test('a fix a little in the future is fresh; a missing time is stale', () => {
    expect(roundYards({ ...base, fix: fix(0, -100, 5, -2000) })).toMatchObject({ stale: false });
    expect(roundYards({ ...base, fix: { ...fix(0, -100), time: NaN } })).toMatchObject({ stale: true });
  });
  test('coordinates that are not numbers: no fix', () => {
    expect(roundYards({ ...base, fix: { at: [NaN, 41.25], accuracyM: 5, time: NOW } })).toEqual({ kind: 'noFix' });
  });
  test('an empty or broken green: not mapped, not a crash', () => {
    expect(roundYards({ ...base, green: [], fix: fix(0, -100) })).toEqual({ kind: 'notMapped' });
    expect(roundYards({ ...base, green: [[]], fix: fix(0, -100) })).toEqual({ kind: 'notMapped' });
  });
  test('no usable outline: never away', () => {
    expect(roundYards({ ...base, outline: [[[]]], fix: fix(0, 10_000) })).toMatchObject({ kind: 'yards' });
  });
  test('weak and stale together', () => {
    expect(roundYards({ ...base, fix: fix(0, -100, 30, 60_000) })).toMatchObject({ weak: { plusMinusYd: yd(30) }, stale: true });
  });
});

test('away starts just past one mile outside the outline', () => {
  // the outline's top edge is at y = 400
  expect(roundYards({ ...base, fix: fix(0, 400 + 1600) })).toMatchObject({ kind: 'yards' });
  expect(roundYards({ ...base, fix: fix(0, 400 + 1620) })).toEqual({ kind: 'away', miles: 1 });
});

test('a tapped pin: the big number is the distance to it, F/C/B still from the green', () => {
  const r = roundYards({ ...base, pin: at(5, 10), fix: fix(0, -100) });
  expect(r).toMatchObject({ kind: 'yards', front: yd(85), center: yd(100), back: yd(115), onGreen: false });
  expect((r as { toPin: number }).toPin).toBe(Math.round(Math.hypot(5, 110) / 0.9144));
});

test('a tapped pin on the green: still the distance to it, not the center', () => {
  const r = roundYards({ ...base, pin: at(0, 12), fix: fix(0, -3) });
  expect(r).toMatchObject({ onGreen: true, toPin: yd(15), center: yd(3) });
});

test('a measured point: yards from you and to the pin, each only when known', () => {
  expect(pointYards(at(0, 0), at(0, -100), at(0, 50))).toEqual({ fromYou: yd(100), toPin: yd(50) });
  expect(pointYards(at(0, 0), undefined, at(0, 50))).toEqual({ fromYou: undefined, toPin: yd(50) });
  expect(pointYards(at(0, 0), at(0, -100), undefined)).toEqual({ fromYou: yd(100), toPin: undefined });
  expect(pointYards(at(0, 0), at(0, 0), at(0, 0))).toEqual({ fromYou: 0, toPin: 0 });
});

describe('hazardsInPlay', () => {
  const sand = (id: string, poly: Polygon): Feature => ({ id, poly });
  // you 150 m south of the green's center; a bunker 10 m right of the front, one left of the line behind you
  const you = at(0, -150);
  const course = { bunkers: [sand('right', rect(20, -10, 10, 10)), sand('behind', rect(0, -200, 10, 10))], water: [] };

  test('lists what is along your line to the pin, not what is behind you', () => {
    const list = hazardsInPlay(you, green, 'center', course);
    expect(list.map((h) => h.id)).toEqual(['right']);
    expect(hazardText(list[0])).toBe(`Bunker right · reach ${yd(135)} · carry ${yd(145)}`);
  });
  test('water first on a tie, and "in the way" when the line crosses it', () => {
    const pond = rect(0, -100, 40, 10);
    const list = hazardsInPlay(you, green, 'center', { bunkers: [sand('b', pond)], water: [sand('w', pond)] });
    expect(list.map((h) => h.kind)).toEqual(['water', 'bunker']);
    expect(hazardText(list[0])).toBe(`Water in the way · reach ${yd(45)} · carry ${yd(55)}`);
  });
  test('a point pin is used as stored', () => {
    // pin far left of the green: the line no longer passes the right-side bunker within 20 yd
    expect(hazardsInPlay(you, green, at(-200, 0), course)).toEqual([]);
    // a pin on the green's right edge brings a bunker 27 m right of center into play (the center line misses it)
    const wide = { bunkers: [sand('far right', rect(32, 0, 10, 10))], water: [] };
    expect(hazardsInPlay(you, green, 'center', wide)).toEqual([]);
    expect(hazardsInPlay(you, green, at(10, 0), wide).map((h) => h.id)).toEqual(['far right']);
  });
  test('the spoken label has words for the dots', () => {
    const [h] = hazardsInPlay(you, green, 'center', course);
    expect(hazardLabel(h)).toBe(`Bunker on the right, reach ${yd(135)} yards, carry ${yd(145)} yards`);
  });
  test('none on the green', () => {
    expect(hazardsInPlay(at(0, 5), green, 'center', course)).toEqual([]);
  });

  test('Miracle Hill hole 5, from its tee end: one greenside bunker, on the right', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest loads the JSON fixtures
    const fixture = (name: string): OverpassJson => require(`../../test/fixtures/osm/${name}.json`);
    const refs = parseSearch(fixture('search')).find((h) => h.name === 'Miracle Hill Golf Course')!.refs;
    const geo = parseCourse(fixture('miracle-hill'), refs);
    const hole = geo.holes.find((h) => h.ref === '5')!;
    const g = geo.greens.find((f) => f.id === hole.greenId)!.poly;
    const tee = teeEnd(hole, geo.greens);
    const list = hazardsInPlay(tee, g, 'center', geo);
    const greenside = list.filter((h) => h.reachYd > greenFCB(tee, g).front! - 20);
    expect(greenside).toHaveLength(1);
    expect(greenside[0]).toMatchObject({ kind: 'bunker', side: 'right', inTheWay: false });
    // the fixture also maps a fairway bunker on the left, 13 m off the hole line, before the green
    expect(list[0]).toMatchObject({ kind: 'bunker', side: 'left' });
    expect(list).toHaveLength(2);
  });
});

describe('a green from the golfer\'s tap', () => {
  const tap = at(5, 200); // nowhere near the mapped green
  const greens: Feature[] = [{ id: 'g1', poly: green }];

  test('a tap-only green gives center only, never on the green, whatever pin was picked', () => {
    expect(holeGreen(undefined, greens, tap)).toBe(tap);
    expect(roundYards({ ...base, green: tap, pin: 'back', fix: fix(5, 100) })).toEqual({
      kind: 'yards', front: undefined, center: yd(100), back: undefined, toPin: yd(100), onGreen: false, source: 'tap', stale: false,
    });
    // standing on the tap: still not on the green, 0 to it
    expect(roundYards({ ...base, green: tap, fix: fix(5, 200) })).toMatchObject({ onGreen: false, center: 0, toPin: 0 });
  });

  test('a tap inside a mapped green polygon gives that polygon, with full F/C/B', () => {
    const g = holeGreen(undefined, greens, at(3, 4));
    expect(g).toBe(green);
    expect(roundYards({ ...base, green: g, fix: fix(0, -100) })).toMatchObject({
      front: yd(85), center: yd(100), back: yd(115), onGreen: false, source: 'polygon',
    });
  });

  test("the hole's own mapped green wins over a tap; no green and no tap is not mapped", () => {
    const other = rect(0, 200, 20, 30);
    expect(holeGreen('g2', [...greens, { id: 'g2', poly: other }], at(3, 4))).toBe(other);
    expect(holeGreen(undefined, greens)).toBeUndefined();
    expect(holeGreen('gone', greens)).toBeUndefined();
    expect(roundYards({ ...base, green: [NaN, NaN], fix: fix(0, -100) })).toEqual({ kind: 'notMapped' });
  });

  test('hazards on a tap-only green run to the tap', () => {
    const course = { bunkers: [{ id: 'b', poly: rect(5, 150, 10, 10) }], water: [] };
    expect(hazardsInPlay(at(5, 0), tap, 'front', course).map((h) => h.id)).toEqual(['b']);
  });
});

describe('Field Club: greens, no hole lines', () => {
  const raw: OverpassJson = require('../../test/fixtures/osm/field-club.json');
  const refs = parseSearch(raw).filter((h) => h.name?.startsWith('Field Club')).flatMap((h) => h.refs);
  const geo = parseCourse(raw, refs);

  test('18 placeholder holes (no holes tag in OSM, so 18 is the default), all not mapped, pars unknown', () => {
    const holes = withPlaceholderHoles(geo.holes, geo.greens, geo.tags);
    expect(geo.tags.holes).toBeUndefined();
    expect(holes.map((h) => h.index)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    for (const h of holes) {
      expect(h.line).toEqual([]);
      expect(h.greenId).toBeUndefined();
      expect(h.par).toBeUndefined();
      expect(holeGreen(h.greenId, geo.greens)).toBeUndefined();
    }
  });

  test('a tap inside a mapped green gives front, center and back', () => {
    const [g1, g2] = geo.greens.map((g) => g.poly);
    const g = holeGreen(undefined, geo.greens, centroid(g1));
    expect(g).toBe(g1);
    const you = centroid(g2); // standing on another green, inside the course
    const fcb = greenFCB(you, g1);
    const fix: Fix = { at: you, accuracyM: 5, time: NOW - 1000 };
    expect(roundYards({ ...base, outline: geo.outline, green: g, fix })).toMatchObject({
      kind: 'yards', front: Math.round(fcb.front!), center: Math.round(fcb.center), back: Math.round(fcb.back!), onGreen: false, source: 'polygon',
    });
    expect(fcb.front).toBeLessThan(fcb.center);
    expect(fcb.center).toBeLessThan(fcb.back!);
  });
});

describe('canAutoChange', () => {
  test('false for 2 minutes after a hand pick, then true; true with no hand pick', () => {
    expect(canAutoChange(1_000_000)).toBe(true);
    expect(canAutoChange(1_000_000, 1_000_000)).toBe(false);
    expect(canAutoChange(1_119_999, 1_000_000)).toBe(false);
    expect(canAutoChange(1_120_000, 1_000_000)).toBe(true);
  });
});

// the club the screen picks for these yards
const clubShown = (y: RoundYards, playsLike: { yd: number } | undefined, clubs: Club[], shots: Parameters<typeof suggestClub>[1]) => {
  const target = clubTarget(y, playsLike);
  return target === undefined ? null : suggestClub(clubs, shots, target);
};

describe('heights and plays-like', () => {
  // a 10 m grid from (-50, -250), rising 0.3 m per row (3 % uphill to the north): row r is 300 + 0.3·r m
  const grid: HeightGrid = {
    origin: at(-50, -250),
    stepM: 10,
    cols: 11,
    rows: 31,
    m: Array.from({ length: 11 * 31 }, (_, i) => 300 + 0.3 * Math.floor(i / 11)),
  };
  const ft = (m: number) => m / 0.3048;

  test('at you and at the pin, in feet', () => {
    // you at row 15, the center pin at the green's middle (row 25)
    const h = heightsFt(at(0, -100), green, 'center', grid);
    expect(h.youFt).toBeCloseTo(ft(304.5), 6);
    expect(h.pinFt).toBeCloseTo(ft(307.5), 6);
    // a point pin as stored (row 24), and the front pin on your line (y −15, between rows 23 and 24)
    expect(heightsFt(at(0, -100), green, at(0, -10), grid).pinFt).toBeCloseTo(ft(307.2), 6);
    expect(heightsFt(at(0, -100), green, 'front', grid).pinFt).toBeLessThan(ft(307.5));
    // a tap-only green: the tap is the pin, whatever was picked
    expect(heightsFt(at(0, -100), at(0, -50), 'back', grid).pinFt).toBeCloseTo(ft(306), 6);
    expect(heightsFt(at(0, -100), at(0, -50), at(0, -10), grid).pinFt).toBeCloseTo(ft(306), 6); // even a point pin
  });

  test('null where there is no height: no grid, off the grid, no green', () => {
    expect(heightsFt(at(0, -100), green, 'center')).toEqual({ youFt: null, pinFt: null });
    expect(heightsFt(at(200, -100), green, 'center', grid)).toEqual({ youFt: null, pinFt: ft(307.5) });
    expect(heightsFt(at(0, -100), undefined, 'center', grid)).toEqual({ youFt: ft(304.5), pinFt: null });
  });

  const shown = roundYards({ ...base, fix: fix(0, -100) });
  test('the card: the big number plus the rise, and its line', () => {
    const toPin = (shown as { toPin: number }).toPin;
    expect(playsLikeShown(shown, { youFt: 1000, pinFt: 1012 })).toEqual({ yd: toPin + 4, text: '+4 uphill' });
    expect(playsLikeShown(shown, { youFt: 1009, pinFt: 1000 })).toEqual({ yd: toPin - 3, text: '\u22123 downhill' });
    expect(playsLikeShown(shown, { youFt: 1000, pinFt: 1002 })).toEqual({ yd: toPin, text: 'level' });
  });

  test('the card adds to the picked pin, not the center', () => {
    const front = roundYards({ ...base, pin: 'front', fix: fix(0, -100) });
    const { toPin, center } = front as { toPin: number; center: number };
    expect(toPin).not.toBe(center);
    expect(playsLikeShown(front, { youFt: 1000, pinFt: 1012 })?.yd).toBe(toPin + 4);
  });

  test('no card without both heights, on the green, or without yards', () => {
    expect(playsLikeShown(shown, { youFt: null, pinFt: 1000 })).toBeUndefined();
    expect(playsLikeShown(shown, { youFt: 1000, pinFt: null })).toBeUndefined();
    expect(playsLikeShown(roundYards({ ...base, fix: fix(2, 5) }), { youFt: 1000, pinFt: 1012 })).toBeUndefined();
    expect(playsLikeShown({ kind: 'notMapped' }, { youFt: 1000, pinFt: 1012 })).toBeUndefined();
  });

  test('the club is for the yards shown: plays-like, else plain yards to the pin; none on the green or without yards', () => {
    const toPin = (shown as { toPin: number }).toPin;
    const club = (name: string, carryYd: number): Club => ({ id: name, type: 'iron', name, carryYd, carrySetAt: '', chestYd: null, waistYd: null, kneeYd: null });
    const bag = [club('plain', toPin), club('uphill', toPin + 10)];
    expect(clubShown(shown, undefined, bag, [])?.club.name).toBe('plain');
    expect(clubShown(shown, { yd: toPin + 10 }, bag, [])?.club.name).toBe('uphill');
    expect(clubShown(roundYards({ ...base, fix: fix(2, 5) }), undefined, bag, [])).toBeNull();

    const back = roundYards({ ...base, pin: 'back', fix: fix(0, -100) }) as Extract<RoundYards, { kind: 'yards' }>;
    expect(clubShown(back, undefined, [club('center', back.center), club('back', back.toPin)], [])?.club.name).toBe('back');
    // five marked shots move 'long' from its typed number to the yards shown
    const long = club('long', toPin + 40);
    const mark = { roundId: 'r', holeIndex: 1, clubId: 'long', swing: 'full' as const, lat: 0, lon: 0, lie: 'fairway' as const, markedAt: '1' };
    const five = Array.from({ length: 5 }, (_, i) => ({ ...mark, id: `${i}`, yd: toPin + 20 }));
    const two = [club('other', toPin + 30), long];
    expect(clubShown(shown, undefined, two, [])?.club.name).toBe('other');
    expect(clubShown(shown, undefined, two, five)?.club.name).toBe('long');
    expect(clubShown({ kind: 'notMapped' }, undefined, bag, [])).toBeNull();
  });

  test('a weak or stale fix still gets the card (the screen mutes it)', () => {
    expect(playsLikeShown(roundYards({ ...base, fix: fix(0, -100, 30, 60_000) }), { youFt: 1000, pinFt: 1012 })).toBeDefined();
  });

  test('Miracle Hill hole 5: tee end to the center pin, from the recorded USGS heights', () => {
    /* eslint-disable @typescript-eslint/no-require-imports -- jest loads the JSON fixtures */
    const osm = (name: string): OverpassJson => require(`../../test/fixtures/osm/${name}.json`);
    const recorded: { samples: { locationId: number; value: string }[] } = require('../../test/fixtures/usgs/miracle-hill-5.json');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const refs = parseSearch(osm('search')).find((h) => h.name === 'Miracle Hill Golf Course')!.refs;
    const geo = parseCourse(osm('miracle-hill'), refs);
    const hole = geo.holes.find((h) => h.ref === '5')!;
    const poly = geo.greens.find((g) => g.id === hole.greenId)!.poly;
    // the grid as fetchHeights saves it
    const g = heightGridPoints(hole.line, poly)!;
    const m: (number | null)[] = new Array(g.shape.cols * g.shape.rows).fill(null);
    for (const s of recorded.samples) m[g.points[s.locationId].cell] = Number(s.value);
    const tee = teeEnd(hole, geo.greens);

    const h = heightsFt(tee, poly, 'center', { ...g.shape, m });

    // the expected heights, found the slow way: the nearest recorded sample to each end, within 8 m
    const nearest = (p: LonLat) => {
      const best = recorded.samples.map((s) => ({ d: distanceM(p, g.points[s.locationId].at), v: Number(s.value) })).sort((a, b) => a.d - b.d)[0];
      expect(best.d).toBeLessThanOrEqual(8);
      return best.v / 0.3048;
    };
    expect(h.youFt).toBeCloseTo(nearest(tee), 6);
    expect(h.pinFt).toBeCloseTo(nearest(pinPoint(tee, poly, 'center')), 6);
    expect(h.pinFt! - h.youFt!).toBeCloseTo(5.79, 2); // 1.76 m: about 1,042 ft at the tee, 1,048 ft at the pin
    const y = roundYards({ fix: { at: tee, accuracyM: 5, time: NOW }, now: NOW, precise: true, outline: geo.outline, green: poly, pin: 'center' });
    expect(playsLikeShown(y, h)).toEqual({ yd: (y as { toPin: number }).toPin + 2, text: '+2 uphill' });
  });
});

describe('autoHoleTo', () => {
  // hole 1 plays north to a green at 300; hole 2's tee end is 100 m east of it
  const features = {
    holes: [
      { id: 'h1', index: 1, greenId: 'g1', line: [at(0, 0), at(0, 300)] },
      { id: 'h2', index: 2, greenId: 'g2', line: [at(100, 300), at(100, 600)] },
    ],
    tees: [] as Feature[],
    greens: [
      { id: 'g1', poly: rect(0, 300, 20, 20) },
      { id: 'g2', poly: rect(100, 600, 20, 20) },
    ],
  };
  const shown = { kind: 'yards', center: 300, toPin: 300, onGreen: false, source: 'polygon', stale: false } as const;
  const onTee2 = { at: at(100, 300), yards: shown, holeNo: 1, now: NOW, features };

  test('a good fix on the next tee moves you on', () => {
    expect(autoHoleTo(onTee2)).toBe(2);
  });
  test('not on the next tee: no change', () => {
    expect(autoHoleTo({ ...onTee2, at: at(0, 150) })).toBeUndefined();
  });
  test('weak, stale or no yards: no change', () => {
    expect(autoHoleTo({ ...onTee2, yards: { ...shown, weak: {} } })).toBeUndefined();
    expect(autoHoleTo({ ...onTee2, yards: { ...shown, stale: true } })).toBeUndefined();
    expect(autoHoleTo({ ...onTee2, yards: { kind: 'noFix' } })).toBeUndefined();
  });
  test('within 2 minutes of a hand pick: no change; after it: change', () => {
    expect(autoHoleTo({ ...onTee2, lastHandAt: NOW - 119_999 })).toBeUndefined();
    expect(autoHoleTo({ ...onTee2, lastHandAt: NOW - 120_000 })).toBe(2);
  });
  test('not twice from the hole an auto change already left', () => {
    expect(autoHoleTo({ ...onTee2, autoFrom: 1 })).toBeUndefined();
    expect(autoHoleTo({ ...onTee2, autoFrom: 2 })).toBe(2);
  });
});
