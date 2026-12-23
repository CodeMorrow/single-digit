import { mergedPars, pickTee, strokesToday } from './teePick';

const par72 = Array<number | null>(18).fill(4);
const si = par72.map((_, i) => i + 1);
const tee = { rating: 71.4, slope: 128, pars: par72, strokeIndexes: si };

test('par per hole: the tee set wins, the map fills gaps, the longer card sets the length', () => {
  expect(mergedPars([5, null], [4, 3, null])).toEqual([5, 3, null]);
  expect(mergedPars([5, 4], [3])).toEqual([5, 4]);
  expect(mergedPars([], [])).toEqual([]);
});

test('strokes today is the course handicap on the tee, par summed over 18 holes', () => {
  expect(strokesToday(tee, [], 8.4)).toBe('9 strokes'); // 8.4 × 128/113 − 0.6 = 8.9
  expect(strokesToday({ ...tee, pars: [] }, par72, 8.4)).toBe('9 strokes');
  expect(strokesToday({ ...tee, rating: 72, slope: 113 }, [], 1)).toBe('1 stroke');
  expect(strokesToday({ ...tee, rating: 72, slope: 113 }, [], 0)).toBe('0 strokes');
  expect(strokesToday({ ...tee, rating: 72, slope: 113 }, [], -2)).toBe('+2');
});

test('strokes today says what is missing', () => {
  expect(strokesToday({ ...tee, pars: par72.slice(9) }, [], 8.4)).toBe('Needs an 18-hole card');
  expect(strokesToday(tee, [...par72, 4], 8.4)).toBe('Needs an 18-hole card');
  expect(strokesToday({ ...tee, rating: null }, [], 8.4)).toBe('Add rating and slope');
  expect(strokesToday({ ...tee, slope: null }, [], 8.4)).toBe('Add rating and slope');
  expect(strokesToday({ ...tee, pars: [null, ...par72.slice(1)] }, [], 8.4)).toBe('Add par for every hole');
  expect(strokesToday(tee, [], null)).toBe('Add your index on Play');
  // missing, or a number used twice: the round would get no strokes, so don't promise any
  expect(strokesToday({ ...tee, strokeIndexes: [] }, [], 8.4)).toBe('Needs stroke indexes 1–18');
  expect(strokesToday({ ...tee, strokeIndexes: [1, ...si.slice(0, 17)] }, [], 8.4)).toBe('Needs stroke indexes 1–18');
});

test('the tee to play: the choice, else the suggested one, else the first', () => {
  const tees = [{ id: 'blue', yards: 6560 }, { id: 'white', yards: 6120 }];
  const ids = (r: ReturnType<typeof pickTee>) => [r.suggested?.id, r.tee?.id];
  expect(ids(pickTee(tees, 220))).toEqual(['white', 'white']);
  expect(ids(pickTee(tees, 220, 'blue'))).toEqual(['white', 'blue']);
  expect(ids(pickTee(tees, 220, 'gone'))).toEqual(['white', 'white']);
  expect(ids(pickTee(tees, null))).toEqual([undefined, 'blue']);
  expect(ids(pickTee(tees.slice(1), 250))).toEqual([undefined, 'white']); // one tee: no tag
  expect(ids(pickTee([], 220))).toEqual([undefined, undefined]);
});
