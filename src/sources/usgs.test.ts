import { heightGridPoints, type LonLat } from '../geo/geo';
import { parseCourse, parseSearch, type OverpassJson } from './osm';
import { MAX_POINTS, USGS_URL, getSamples } from './usgs';

const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const offline = () => Promise.reject(new TypeError('Network request failed'));
// Seen live: a failure is a 200 with an error body.
const errorBody = { error: { code: 400, message: 'Unable to complete operation.', details: [] } };

let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});
const deps = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};
const sent = (call: number): LonLat[] => JSON.parse(new URLSearchParams(fetchMock.mock.calls[call][1].body).get('geometry')!).points;

test('Miracle Hill hole 5: one POST, 330 heights in order', async () => {
  /* eslint-disable @typescript-eslint/no-require-imports -- jest loads the JSON fixtures */
  const osm = (name: string): OverpassJson => require(`../../test/fixtures/osm/${name}.json`);
  const recorded = require('../../test/fixtures/usgs/miracle-hill-5.json');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const refs = parseSearch(osm('search')).find((h) => h.name === 'Miracle Hill Golf Course')!.refs;
  const geo = parseCourse(osm('miracle-hill'), refs);
  const hole = geo.holes.find((h) => h.ref === '5')!;
  const points = heightGridPoints(hole.line, geo.greens.find((g) => g.id === hole.greenId)!.poly)!.points.map((p) => p.at);
  fetchMock.mockResolvedValueOnce(ok(recorded));

  const m = await getSamples(points, deps());

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe(USGS_URL);
  expect(init.method).toBe('POST');
  const form = new URLSearchParams(init.body);
  expect(form.get('geometryType')).toBe('esriGeometryMultipoint');
  expect(form.get('returnFirstValueOnly')).toBe('true');
  expect(form.get('f')).toBe('json');
  expect(JSON.parse(form.get('geometry')!)).toEqual({ points, spatialReference: { wkid: 4326 } });
  // the recorded answer's locations are the points sent (USGS echoes them)
  expect(recorded.samples[5].location.x).toBeCloseTo(points[5][0], 9);
  expect(m).toHaveLength(330);
  expect(m[0]).toBeCloseTo(318.176, 3);
  expect(m.every((h) => h !== null && h > 316 && h < 323)).toBe(true);
});

test('points with no data come back null: left out, or "NoData"', async () => {
  fetchMock.mockResolvedValueOnce(
    ok({ samples: [{ locationId: 2, value: '310.5' }, { locationId: 0, value: '300.25' }, { locationId: 3, value: 'NoData' }] }),
  );
  expect(await getSamples([[-96, 41], [-40, 35], [-96.1, 41], [2.35, 48.85]], deps())).toEqual([300.25, null, 310.5, null]);
});

test('a locationId out of range is ignored', async () => {
  fetchMock.mockResolvedValueOnce(ok({ samples: [{ locationId: 1, value: '1' }, { locationId: -1, value: '2' }, { locationId: 0.5, value: '3' }] }));
  const m = await getSamples([[-96, 41]], deps());
  expect(m).toEqual([null]);
  expect(Object.keys(m)).toEqual(['0']); // no stray "-1" or "0.5" key either
});

test('odd entries read as no data, never as 0 m', async () => {
  fetchMock.mockResolvedValueOnce(
    ok({
      samples: [null, { locationId: 0, value: null }, { locationId: 1, value: '' }, { locationId: 2, value: true }, { locationId: '3', value: '5' }, { locationId: 4, value: 301 }],
    }),
  );
  expect(await getSamples([[-96, 41], [-96, 41], [-96, 41], [-96, 41], [-96, 41]], deps())).toEqual([null, null, null, null, 301]);
});

test('a 4xx stops at once, with no retry', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 400, text: async () => '' });
  await expect(getSamples([[-96, 41]], deps())).rejects.toMatchObject({ kind: 'http' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('over 1,000 points: split into requests, heights kept in order', async () => {
  const points: LonLat[] = Array.from({ length: 2 * MAX_POINTS + 500 }, (_, i) => [i, 0]);
  // answer each point's height as its longitude, so the order can be checked
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
    const pts: LonLat[] = JSON.parse(new URLSearchParams(init.body as string).get('geometry')!).points;
    return ok({ samples: pts.map((p, i) => ({ locationId: i, value: String(p[0]) })) });
  });
  const m = await getSamples(points, deps());
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect([sent(0).length, sent(1).length, sent(2).length]).toEqual([1000, 1000, 500]);
  expect(m).toEqual(points.map((p) => p[0]));
});

test('exactly 1,000 points is one request; none is no request', async () => {
  fetchMock.mockResolvedValue(ok({ samples: [] }));
  expect(await getSamples(Array.from({ length: MAX_POINTS }, () => [-96, 41] as LonLat), deps())).toHaveLength(MAX_POINTS);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(await getSamples([], deps())).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('an error body is retried, 2 s then 4 s apart, and ends in busy', async () => {
  fetchMock.mockResolvedValue(ok(errorBody));
  const d = deps();
  await expect(getSamples([[-96, 41]], d)).rejects.toMatchObject({ kind: 'busy', message: 'USGS: Unable to complete operation.' });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(d.waits).toEqual([2000, 4000]);
});

test('an error body, then an answer', async () => {
  fetchMock.mockResolvedValueOnce(ok(errorBody)).mockResolvedValueOnce(ok({ samples: [{ locationId: 0, value: '300' }] }));
  expect(await getSamples([[-96, 41]], deps())).toEqual([300]);
});

test('no samples list is a parse error', async () => {
  fetchMock.mockResolvedValue(ok({ something: 'else' }));
  await expect(getSamples([[-96, 41]], deps())).rejects.toMatchObject({ kind: 'parse' });
});

test('offline stops at once, with no retry', async () => {
  fetchMock.mockImplementation(offline);
  await expect(getSamples([[-96, 41]], deps())).rejects.toMatchObject({ kind: 'offline' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
