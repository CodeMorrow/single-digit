// Heights from USGS 3DEP (1 m lidar, US only; public domain). One POST per 1,000 points.
// Seen live 2026-12-17: a point with no data is left out of `samples` (matched here by locationId),
// and a failure is an HTTP 200 with an `error` body.

import type { LonLat } from '../geo/geo';
import { FetchError, fetchJson } from './fetchJson';

export const USGS_URL = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples';
/** Points per request: the service takes 2,000, and 1,000 took about 11 s. */
export const MAX_POINTS = 1000;
const TRIES = 3;
const WAIT_MS = [2000, 4000];
const FETCH_MS = 30_000;

type Deps = { sleep?: (ms: number) => Promise<void> };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Heights in metres, one per point in order; null where USGS has none (outside the US, or a gap). */
export async function getSamples(points: LonLat[], deps: Deps = {}): Promise<(number | null)[]> {
  const out: (number | null)[] = [];
  for (let i = 0; i < points.length; i += MAX_POINTS) out.push(...(await oneRequest(points.slice(i, i + MAX_POINTS), deps)));
  return out;
}

async function oneRequest(points: LonLat[], { sleep = wait }: Deps): Promise<(number | null)[]> {
  const body = new URLSearchParams({
    geometry: JSON.stringify({ points, spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryMultipoint',
    returnFirstValueOnly: 'true',
    f: 'json',
  }).toString();
  let last = new FetchError('busy', 'no try made');
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await sleep(WAIT_MS[i - 1]);
    try {
      const raw = await fetchJson(USGS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        timeoutMs: FETCH_MS,
      });
      return readSamples(raw, points.length);
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      last = e;
      // offline won't change in 6 s, and a 4xx is the same request failing again
      if (e.kind === 'offline' || e.kind === 'http') throw e;
    }
  }
  throw last;
}

function readSamples(raw: unknown, n: number): (number | null)[] {
  const json = raw as { error?: { message?: string }; samples?: ({ locationId?: unknown; value?: unknown } | null)[] };
  // An error body is the server failing, not us: retried as busy.
  if (json?.error) throw new FetchError('busy', `USGS: ${json.error.message ?? 'error'}`);
  if (!Array.isArray(json?.samples)) throw new FetchError('parse', 'USGS: no samples');
  const out: (number | null)[] = new Array(n).fill(null);
  for (const s of json.samples) {
    const id = s?.locationId;
    const raw = s?.value;
    // Number(null) and Number('') are 0: only a real number or a non-empty string counts ("NoData" gives NaN)
    const v = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    if (Number.isInteger(id) && (id as number) >= 0 && (id as number) < n && Number.isFinite(v)) out[id as number] = v;
  }
  return out;
}
