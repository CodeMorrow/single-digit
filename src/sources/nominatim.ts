// Place names for search. Policy: called on submit only (no type-ahead), at most 1 request a second, real User-Agent.
// Data © OpenStreetMap contributors, ODbL.

import type { LonLat } from '../geo/geo';
import { FetchError, fetchJson } from './fetchJson';

const URL_BASE = 'https://nominatim.openstreetmap.org/search';
let lastCall = 0;

export async function findPlace(q: string): Promise<{ name: string; center: LonLat } | null> {
  // Reserve the slot before waiting, so two quick calls still go out a second apart.
  const gap = Math.max(0, lastCall + 1000 - Date.now());
  lastCall = Date.now() + gap;
  if (gap > 0) await new Promise((r) => setTimeout(r, gap));
  const raw = await fetchJson(`${URL_BASE}?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, { timeoutMs: 15_000 });
  if (!Array.isArray(raw)) throw new FetchError('parse', 'nominatim: not a list');
  if (raw.length === 0) return null;
  const { lat, lon, display_name } = raw[0] as { lat?: string; lon?: string; display_name?: string };
  const center: LonLat = [Number(lon), Number(lat)];
  if (!center.every(Number.isFinite)) throw new FetchError('parse', 'nominatim: no coordinates');
  return { name: display_name ?? q, center };
}
