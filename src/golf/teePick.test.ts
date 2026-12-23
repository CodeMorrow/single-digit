import { mergedPars, strokesToday } from './teePick';

const par72 = Array<number | null>(18).fill(4);
const tee = { rating: 71.4, slope: 128, pars: par72 };

test('par per hole: the tee set wins, the map fills gaps, the longer card sets the length', () => {
  expect(mergedPars([5, null], [4, 3, null])).toEqual([5, 3, null]);
  expect(mergedPars([5, 4], [3])).toEqual([5, 4]);
  expect(mergedPars([], [])).toEqual([]);
});

test('strokes today is the course handicap on the tee, par summed over 18 holes', () => {
  expect(strokesToday(tee, [], 8.4)).toBe('9 strokes'); // 8.4 × 128/113 − 0.6 = 8.9
  expect(strokesToday({ ...tee, pars: [] }, par72, 8.4)).toBe('9 strokes');
  expect(strokesToday({ rating: 72, slope: 113, pars: par72 }, [], 1)).toBe('1 stroke');
  expect(strokesToday({ rating: 72, slope: 113, pars: par72 }, [], 0)).toBe('0 strokes');
  expect(strokesToday({ rating: 72, slope: 113, pars: par72 }, [], -2)).toBe('+2');
});

test('strokes today says what is missing', () => {
  expect(strokesToday({ ...tee, pars: par72.slice(9) }, [], 8.4)).toBe('Needs an 18-hole card');
  expect(strokesToday(tee, [...par72, 4], 8.4)).toBe('Needs an 18-hole card');
  expect(strokesToday({ ...tee, rating: null }, [], 8.4)).toBe('Add rating and slope');
  expect(strokesToday({ ...tee, slope: null }, [], 8.4)).toBe('Add rating and slope');
  expect(strokesToday({ ...tee, pars: [null, ...par72.slice(1)] }, [], 8.4)).toBe('Add par for every hole');
  expect(strokesToday(tee, [], null)).toBe('Add your index on Play');
});
