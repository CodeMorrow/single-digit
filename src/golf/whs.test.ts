import { courseHandicap, differential, countingDifferentials, estimateIndex, stablefordPoints, strokesOn, suggestedTee, validStrokeIndexes, type DiffHole } from './whs';

const oneTo18 = Array.from({ length: 18 }, (_, i) => i + 1);
const round18 = (score: number, strokes: number | null): DiffHole[] => oneTo18.map(() => ({ par: 4, score, strokes }));

test('course handicap: index × slope / 113 + rating − par, halves up', () => {
  expect(courseHandicap(8.4, 128, 71.4, 72)).toBe(9);
  expect(courseHandicap(8.5, 113, 72, 72)).toBe(9);
  expect(courseHandicap(-2.5, 113, 72, 72)).toBe(-2);
  expect(courseHandicap(-0.3, 113, 72, 72)).toBe(0); // not -0
});

test('stroke indexes must be 1 to 18, each once', () => {
  expect(validStrokeIndexes([...oneTo18].reverse())).toBe(true);
  expect(validStrokeIndexes(oneTo18.slice(0, 17))).toBe(false);
  expect(validStrokeIndexes([...oneTo18, 19])).toBe(false);
  expect(validStrokeIndexes([...oneTo18.slice(0, 17), 1])).toBe(false);
  expect(validStrokeIndexes([...oneTo18.slice(0, 17), null])).toBe(false);
});

test.each([
  [0, 0, 0],
  [9, 1, 0],
  [18, 1, 1],
  [20, 2, 1],
  [-2, 0, -1],
  [-20, -1, -2],
])('course handicap %i: strokes on index 1 and 18', (h, first, last) => {
  expect(strokesOn(h, 1)).toBe(first);
  expect(strokesOn(h, 18)).toBe(last);
});

test('strokes add up to the course handicap', () => {
  for (let h = -20; h <= 54; h++) expect(oneTo18.reduce((sum, si) => sum + strokesOn(h, si), 0)).toBe(h);
});

test('the remainder stops at its stroke index', () => {
  expect([strokesOn(9, 9), strokesOn(9, 10), strokesOn(-2, 16), strokesOn(-2, 17)]).toEqual([1, 0, 0, -1]);
});

test('Stableford points', () => {
  expect(stablefordPoints(4, 4, 0)).toBe(2);
  expect(stablefordPoints(4, 4, 1)).toBe(3);
  expect(stablefordPoints(5, 4, -1)).toBe(0);
  expect(stablefordPoints(9, 4, 1)).toBe(0);
});

test('differential caps each hole and rounds to one decimal', () => {
  expect(differential(round18(5, 0), 71.4, 128)).toBe(16.4); // 113 / 128 × 18.6
  expect(differential(round18(12, 1), 72, 113)).toBe(54); // par + 2 + 1
  expect(differential(round18(12, null), 72, 113)).toBe(90); // par + 5
  expect(differential(round18(12, -1), 72, 113)).toBe(18); // plus handicap: the cap is par + 1
  expect(differential(round18(3, 0), 72.25, 113)).toBe(-18.2); // minus halves go up
});

test('no differential without 18 scored holes with a par', () => {
  const holes = round18(5, 0);
  expect(differential(holes.slice(0, 17), 72, 113)).toBeNull();
  expect(differential([...holes, holes[0]], 72, 113)).toBeNull();
  expect(differential([...holes.slice(0, 17), { par: 4, score: null, strokes: 0 }], 72, 113)).toBeNull();
  expect(differential([...holes.slice(0, 17), { par: null, score: 5, strokes: 0 }], 72, 113)).toBeNull();
});

// Differentials 1…n, so the average of the lowest k is (k + 1) / 2.
test.each([
  [3, -1], [4, 0], [5, 1], [6, 0.5], [7, 1.5], [8, 1.5], [9, 2], [11, 2], [12, 2.5], [14, 2.5],
  [15, 3], [16, 3], [17, 3.5], [18, 3.5], [19, 4], [20, 4.5],
])('estimate from %i differentials', (n, expected) => {
  expect(estimateIndex(Array.from({ length: n }, (_, i) => n - i))).toBe(expected);
});

test('estimate needs 3, uses the latest 20 and rounds to one decimal', () => {
  expect(estimateIndex([5, 6])).toBeNull();
  expect(estimateIndex([2, 2.1, 2.2])).toBe(0);
  expect(estimateIndex([1.95, 3, 4])).toBe(0); // not -0
  expect(estimateIndex([...Array(20).fill(10), 0])).toBe(10);
  expect(estimateIndex([10.1, 10.2, 30, 30, 30, 30, 30])).toBe(10.2);
});

test('suggested tee is closest to drive × 28', () => {
  const tees = [{ yards: 6900 }, { yards: 6500 }, { yards: 6000 }];
  expect(suggestedTee(tees, 235)).toBe(tees[1]); // 6580
  expect(suggestedTee(tees, 300)).toBe(tees[0]);
  expect(suggestedTee([{ yards: 6660 }, { yards: 6500 }], 235)).toEqual({ yards: 6660 }); // tie
  expect(suggestedTee([], 235)).toBeNull();
});

test("the estimate stops at 54.0", () => {
  expect(estimateIndex([88, 88, 88])).toBe(54);
  expect(estimateIndex([55.9, 90, 90])).toBe(53.9);
});

test("the counting differentials are the lowest of the latest 20, newer first on a tie", () => {
  expect(countingDifferentials([9, 7])).toEqual([]);
  expect(countingDifferentials([9, 7, 8])).toEqual([1]);
  expect(countingDifferentials([8, 6, 9, 6, 7, 10])).toEqual([1, 3]);
  // the 21st is too old to count, however low
  expect(countingDifferentials([...Array(20).fill(9), 1])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
});
