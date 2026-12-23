import { averageScore, fairways, greens, parOf, putting, scoreMark, scoreName, toParText, totals, type HoleScore } from './score';

const circle = (count: number, filled = false) => ({ shape: 'circle', count, filled });
const square = (count: number, filled = false) => ({ shape: 'square', count, filled });
const hole = (score: number | null, par: number | null = 4, rest: Partial<HoleScore> = {}): HoleScore => ({ par, score, ...rest });

test.each([
  [1, 3, circle(1, true), 'Hole-in-one'],
  [1, 4, circle(1, true), 'Hole-in-one'],
  [1, 5, circle(1, true), 'Hole-in-one'],
  [2, 6, circle(3), 'Albatross'], // 4 under
  [2, 5, circle(3), 'Albatross'],
  [2, 4, circle(2), 'Eagle'],
  [3, 4, circle(1), 'Birdie'],
  [4, 4, null, 'Par'],
  [5, 4, square(1), 'Bogey'],
  [6, 4, square(2), 'Double bogey'],
  [7, 4, square(1, true), 'Triple bogey'],
  [8, 4, square(1, true), '+4'],
])('%i on a par %i', (score, par, mark, name) => {
  expect(scoreMark(score, par)).toEqual(mark);
  expect(scoreName(score, par)).toBe(name);
});

test('unknown par has no mark and no name, even for an ace', () => {
  for (const score of [1, 4]) {
    expect(scoreMark(score, null)).toBeNull();
    expect(scoreName(score, null)).toBeNull();
  }
});

test('out, in and total for 18 holes', () => {
  const holes = [...Array(9).fill(hole(5)), ...Array(9).fill(hole(3))];
  expect(totals(holes)).toEqual({
    out: { score: 45, holes: 9, toPar: 9, parHoles: 9 },
    in: { score: 27, holes: 9, toPar: -9, parHoles: 9 },
    total: { score: 72, holes: 18, toPar: 0, parHoles: 18 },
  });
});

test('a 9-hole round has nothing in', () => {
  const t = totals(Array(9).fill(hole(4)));
  expect(t.out).toEqual({ score: 36, holes: 9, toPar: 0, parHoles: 9 });
  expect(t.in).toEqual({ score: 0, holes: 0, toPar: null, parHoles: 0 });
  expect(t.total).toEqual(t.out);
});

test('a 19th hole is in the total only', () => {
  const t = totals([...Array(18).fill(hole(4)), hole(5, 3)]);
  expect(t.in).toEqual({ score: 36, holes: 9, toPar: 0, parHoles: 9 });
  expect(t.total).toEqual({ score: 77, holes: 19, toPar: 2, parHoles: 19 });
});

test('unscored holes are left out; unknown par counts strokes but not to par', () => {
  expect(totals([hole(5), hole(null), hole(6, null)]).total).toEqual({ score: 11, holes: 2, toPar: 1, parHoles: 1 });
  expect(totals([hole(6, null)]).total).toEqual({ score: 6, holes: 1, toPar: null, parHoles: 0 });
});

test('green in regulation is score minus putts within par minus two', () => {
  const holes = [
    hole(4, 4, { putts: 2 }), // hit
    hole(4, 4, { putts: 1 }), // missed: on in 3
    hole(3, 5, { putts: 0 }), // hit
    hole(4, 4), // no putts
    hole(4, null, { putts: 2 }),
    hole(null, 4, { putts: 2 }),
  ];
  expect(greens(holes)).toEqual({ hit: 2, of: 3 });
});

test('fairways count picked, scored holes that are not par 3s', () => {
  const holes = [
    hole(4, 4, { fairway: 'hit' }),
    hole(5, 5, { fairway: 'left' }),
    hole(4, null, { fairway: 'right' }),
    hole(3, 3, { fairway: 'hit' }),
    hole(null, 4, { fairway: 'hit' }),
    hole(4),
  ];
  expect(fairways(holes)).toEqual({ hit: 1, of: 3 });
});

test('putts add up over the scored holes that have them, zero included', () => {
  const holes = [hole(4, 4, { putts: 2 }), hole(3, 4, { putts: 0 }), hole(4), hole(null, 4, { putts: 2 })];
  expect(putting(holes)).toEqual({ putts: 2, holes: 2 });
});

test('a null putts or fairway, as the database returns them, counts as not picked', () => {
  const holes = [hole(4, 4, { putts: null, fairway: null })];
  expect(greens(holes)).toEqual({ hit: 0, of: 0 });
  expect(putting(holes)).toEqual({ putts: 0, holes: 0 });
  expect(fairways(holes)).toEqual({ hit: 0, of: 0 });
});

test('to par reads as E, +n or −n', () => {
  expect([toParText(0), toParText(9), toParText(-2)]).toEqual(['E', '+9', '−2']);
});

test('par of a nine is unknown when any hole is', () => {
  expect(parOf([hole(null, 3), hole(5, 5)])).toBe(8);
  expect(parOf([hole(4), hole(4, null), hole(4)])).toBeNull();
});

test("the average is over full rounds only", () => {
  const t = (score: number, holes: number) => ({ score, holes, toPar: null, parHoles: 0 });
  expect(averageScore([t(80, 18), t(40, 9), t(83, 18)])).toBe("81.5");
  expect(averageScore([t(40, 9)])).toBeNull();
  expect(averageScore([])).toBeNull();
});
