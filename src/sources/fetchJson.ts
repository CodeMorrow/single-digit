// The one fetch helper: every failure becomes a typed FetchError so screens can show the right state.

export type FetchErrorKind = 'offline' | 'busy' | 'timeout' | 'http' | 'parse';

export class FetchError extends Error {
  constructor(
    readonly kind: FetchErrorKind,
    message: string,
  ) {
    super(message);
  }
}

// Nominatim's policy requires an app-identifying User-Agent; Overpass asks for one too.
export const USER_AGENT = 'SingleDigit/1.0 (personal golf app; https://github.com/CodeMorrow/single-digit)';

const BUSY = [429, 502, 503, 504];
/** A saved course is ~100 KB; anything this big is not an answer we asked for. */
export const MAX_CHARS = 20_000_000;

export async function fetchJson(
  url: string,
  { timeoutMs, headers, ...init }: Omit<RequestInit, 'headers' | 'signal'> & { timeoutMs: number; headers?: Record<string, string> },
): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const lost = (e: unknown) => new FetchError(ctrl.signal.aborted ? 'timeout' : 'offline', String(e));
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...headers }, signal: ctrl.signal });
    } catch (e) {
      throw lost(e);
    }
    if (BUSY.includes(res.status)) throw new FetchError('busy', `HTTP ${res.status}`);
    if (!res.ok) throw new FetchError('http', `HTTP ${res.status}`);
    let text: string;
    try {
      text = await res.text();
    } catch (e) {
      throw lost(e);
    }
    // shortcut: checked after the body is read (RN fetch can't stream); check Content-Length first if a huge answer ever shows up.
    if (text.length > MAX_CHARS) throw new FetchError('parse', `answer too big: ${text.length} characters`);
    try {
      return JSON.parse(text);
    } catch {
      throw new FetchError('parse', `not JSON: ${text.slice(0, 80)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}
