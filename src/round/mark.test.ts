import { holeMarks, type HoleShot, markBlocked, markStrip, oneAtATime, shotLines, TAP_GUARD_MS } from './mark';
import type { Fix } from './yards';

const fix = (accuracyM: number | null = 5, time = 1000): Fix => ({ at: [-96, 41], accuracyM, time });
const gps = { allowed: true, fix: fix(), now: 1000, precise: true };

test('Mark ball is off without a good fresh fix on the course', () => {
  expect(markBlocked(gps, null)).toBeNull();
  expect(markBlocked(gps, { kind: 'notMapped' })).toBeNull();
  expect(markBlocked({ ...gps, allowed: false }, null)).toContain('location');
  expect(markBlocked({ ...gps, fix: null }, null)).toContain('location');
  expect(markBlocked({ ...gps, fix: { ...fix(), at: [NaN, 41] } }, null)).toContain('location');
  expect(markBlocked(gps, { kind: 'away', miles: 3 })).toContain('course');
  expect(markBlocked({ ...gps, fix: fix(13) }, null)).toContain('weak');
  expect(markBlocked({ ...gps, fix: fix(null) }, null)).toContain('weak');
  expect(markBlocked({ ...gps, precise: false }, null)).toContain('weak');
  expect(markBlocked({ ...gps, now: 11_001 }, null)).toContain('fresh');
});

const mark = (id: string, clubName: string | null, yd: number | null, swing: HoleShot['swing'] = 'full'): HoleShot => ({
  id, clubName, yd, swing, roundId: 'r', holeIndex: 1, clubId: null, lat: 0, lon: 0, lie: 'rough', markedAt: id,
});

test('the strip shows the shot just measured; Undo and the lie go to the newest mark', () => {
  expect(markStrip([])).toBeNull();
  expect(markStrip([mark('a', 'Driver', null)])).toMatchObject({ text: 'Tee shot marked: Driver', shot: { id: 'a' }, latest: { id: 'a' } });
  expect(markStrip([mark('a', null, null)])!.text).toBe('Tee shot marked');
  expect(markStrip([mark('a', 'Driver', 247), mark('b', '8-iron', null)])).toMatchObject({
    text: 'Tee shot: Driver · 247 yd', shot: { id: 'a' }, latest: { id: 'b' },
  });
  const three = [mark('a', 'Driver', 247), mark('b', null, 90), mark('c', '56°', null)];
  expect(markStrip(three)!.text).toBe('Shot 2: 90 yd');
  expect(markStrip([mark('a', null, 0), mark('b', null, null)])!.text).toBe('Tee shot: 0 yd');
  three[1] = mark('b', '56°', 40, 'knee');
  expect(markStrip(three)!.text).toBe('Shot 2: 56°, knee swing · 40 yd');
});

test("a hole's marks are this round's and this hole's", () => {
  const all = [mark('a', null, null), { ...mark('b', null, null), holeIndex: 2 }, { ...mark('c', null, null), roundId: 'x' }];
  expect(holeMarks(all, 'r', 1).map((s) => s.id)).toEqual(['a']);
});

test('Hole done lists each mark with its yards and where the ball went', () => {
  const lie = (m: HoleShot, to: HoleShot['lie']) => ({ ...m, lie: to });
  const hole = [mark('a', 'Driver', 247), lie(mark('b', '56°', 40, 'knee'), 'fairway'), lie(mark('c', null, 12), 'bunker'), lie(mark('d', null, null), 'green')];
  expect(shotLines(hole)).toEqual([
    { id: 'a', club: 'Driver', yd: 247, where: 'to fairway' },
    { id: 'b', club: '56°, knee swing', yd: 40, where: 'to sand' },
    { id: 'c', club: 'No club', yd: 12, where: 'to green' },
  ]);
  // a mark on the green with another after it is listed
  expect(shotLines([lie(mark('a', null, 3), 'green'), lie(mark('b', null, null), 'green')])).toHaveLength(1);
  // off the green, a last mark is a shot still to be measured
  expect(shotLines([mark('a', '7-iron', null)])).toEqual([{ id: 'a', club: '7-iron', yd: null, where: 'no distance' }]);
  expect(shotLines([])).toEqual([]);
});

test('a double tap writes once, also after a failed write', async () => {
  jest.useFakeTimers();
  let done!: () => void;
  const write = jest.fn(() => new Promise<void>((r) => (done = r)));
  const first = oneAtATime(write);
  await oneAtATime(write); // while the first is still writing
  done();
  await first;
  await oneAtATime(write); // just after
  expect(write).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(TAP_GUARD_MS);
  await expect(oneAtATime(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
  jest.advanceTimersByTime(TAP_GUARD_MS);
  await oneAtATime(async () => write.mockClear());
  expect(write).not.toHaveBeenCalled();
  jest.useRealTimers();
});
