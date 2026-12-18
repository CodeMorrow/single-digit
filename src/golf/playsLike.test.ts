import { playsLikeText, playsLikeYd, riseYd } from './playsLike';

test('every 3 ft of rise adds a yard, rounded to whole yards', () => {
  expect(riseYd(12)).toBe(4);
  expect(riseYd(-9)).toBe(-3);
  expect(riseYd(13)).toBe(4); // 4.33
  expect(riseYd(14)).toBe(5); // 4.67
  expect(riseYd(4.5)).toBe(2); // 1.5 rounds up
  expect(riseYd(-4.5)).toBe(-2); // and down the same way
});

test('level under 1 yd either way', () => {
  expect(riseYd(0)).toBe(0);
  expect(riseYd(2.9)).toBe(0);
  expect(riseYd(-2.9)).toBe(0);
  expect(riseYd(3)).toBe(1);
  expect(riseYd(-3)).toBe(-1);
});

test('the number adds the shown rise to the shown yards', () => {
  expect(playsLikeYd(150, 12)).toBe(154);
  expect(playsLikeYd(150, -9)).toBe(147);
  expect(playsLikeYd(150, 2)).toBe(150);
  expect(playsLikeYd(150, 13)).toBe(154); // not 154.33
});

test('the text', () => {
  expect(playsLikeText(12)).toBe('+4 uphill');
  expect(playsLikeText(-9)).toBe('\u22123 downhill');
  expect(playsLikeText(1)).toBe('level');
  expect(playsLikeText(-1)).toBe('level');
});
