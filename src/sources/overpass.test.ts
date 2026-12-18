import { FetchError, MAX_CHARS, USER_AGENT, fetchJson } from './fetchJson';
import { INSTANCES, overpass } from './overpass';

const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const status = (code: number) => ({ ok: false, status: code, text: async () => '' });
const offline = () => Promise.reject(new TypeError('Network request failed'));
const good = { elements: [{ type: 'way', id: 1 }] };

let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

function deps() {
  let t = 0;
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void (waits.push(ms), (t += ms)), clock: () => t, tick: (ms: number) => (t += ms) };
}

test('busy, then the next instance answers: 2 s wait, the other URL, User-Agent sent', async () => {
  fetchMock.mockResolvedValueOnce(status(504)).mockResolvedValueOnce(ok(good));
  const d = deps();
  expect(await overpass('q', d)).toEqual(good);
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([INSTANCES[0], INSTANCES[1]]);
  expect(fetchMock.mock.calls[0][1].headers['User-Agent']).toBe(USER_AGENT);
  expect(fetchMock.mock.calls[0][1].body).toBe('data=q');
  expect(d.waits).toEqual([2000]);
});

test('three busy answers end in busy after 2 s and 4 s waits', async () => {
  fetchMock.mockResolvedValue(status(502));
  const d = deps();
  await expect(overpass('q', d)).rejects.toMatchObject({ kind: 'busy' });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(d.waits).toEqual([2000, 4000]);
});

test('a 200 with a timeout remark counts as busy and is retried', async () => {
  fetchMock.mockResolvedValueOnce(ok({ elements: [], remark: 'runtime error: Query timed out' })).mockResolvedValueOnce(ok(good));
  expect(await overpass('q', deps())).toEqual(good);
});

test('offline stops at once, with no retry', async () => {
  fetchMock.mockImplementation(offline);
  await expect(overpass('q', deps())).rejects.toMatchObject({ kind: 'offline' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('a timeout stops at once, with no retry', async () => {
  fetchMock.mockImplementation(
    (_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
  );
  jest.useFakeTimers();
  const p = overpass('q', deps()).catch((e) => e);
  await jest.advanceTimersByTimeAsync(55_000);
  jest.useRealTimers();
  expect(await p).toMatchObject({ kind: 'timeout' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('the 60 s budget stops further tries', async () => {
  const d = deps();
  fetchMock.mockImplementation(async () => (d.tick(59_000), status(503)));
  await expect(overpass('q', d)).rejects.toMatchObject({ kind: 'busy' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('fetchJson types its failures', async () => {
  fetchMock.mockResolvedValueOnce(status(404));
  await expect(fetchJson('u', { timeoutMs: 1000 })).rejects.toMatchObject({ kind: 'http' });
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, text: async () => '<html>' });
  await expect(fetchJson('u', { timeoutMs: 1000 })).rejects.toMatchObject({ kind: 'parse' });
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, text: async () => `"${'a'.repeat(MAX_CHARS)}"` }); // valid JSON, just too big
  await expect(fetchJson('u', { timeoutMs: 1000 })).rejects.toMatchObject({ kind: 'parse', message: expect.stringContaining('too big') });
  fetchMock.mockImplementationOnce(
    (_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
  );
  const err = (await fetchJson('u', { timeoutMs: 5 }).catch((e) => e)) as FetchError;
  expect(err).toBeInstanceOf(FetchError);
  expect(err.kind).toBe('timeout');
});
