// Live GPS for the Round and Map screens. Foreground only: the phone may lock (no keep-awake), so the watch stops when the
// app goes to the background and starts again when it's active; until a new fix arrives the old one ages into "stale".
// One watch and one 1 s clock for the whole app: the Map is pushed over Round, so both screens read the same store.
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import type { Fix } from "./yards";

export type FixState = {
  /** null until the permission answer is known. */
  allowed: boolean | null;
  /** iOS Precise Location; off means rough fixes, shown as weak. */
  precise: boolean;
  fix: Fix | null;
  error?: string;
  /** Ticks each second, so a fix's age (stale) is re-judged while standing still. */
  now: number;
};

let state: FixState = { allowed: null, precise: true, fix: null, now: Date.now() };
const listeners = new Set<() => void>();
let stopWatch: (() => void) | null = null;

const update = (next: (s: FixState) => FixState) => {
  state = next(state);
  listeners.forEach((l) => l());
};

/** First listener starts the watch, the last one to leave stops it. Exported for tests. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!stopWatch) stopWatch = startWatch();
  return () => {
    listeners.delete(listener);
    if (listeners.size || !stopWatch) return;
    stopWatch();
    stopWatch = null;
    // forgotten now, not at the next start, so the next screen's first render has no fix from an earlier round
    state = { allowed: null, precise: true, fix: null, now: Date.now() };
  };
}

export const getFixState = () => state;

function startWatch(): () => void {
  let alive = true;
  let sub: Location.LocationSubscription | null = null;
  let starting = false;
  const onError = (reason: string) => alive && update((s) => ({ ...s, error: reason }));
  const tick = setInterval(() => update((s) => ({ ...s, now: Date.now() })), 1000);

  const start = async () => {
    if (sub || starting) return;
    starting = true;
    try {
      // Asked again on each return, so a change made in Settings (location, Precise Location) is picked up.
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!alive) return;
      update((s) => ({
        ...s,
        allowed: perm.granted,
        precise: perm.ios?.accuracy !== "reduced",
        error: undefined,
      }));
      if (!perm.granted) return;
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High },
        (l) =>
          alive &&
          update((st) => ({
            ...st,
            error: undefined,
            fix: {
              at: [l.coords.longitude, l.coords.latitude],
              accuracyM: l.coords.accuracy,
              time: l.timestamp,
            },
          })),
        onError,
      );
      // the app may have gone to the background (or the screens closed) while this was starting. Not "=== active":
      // the first permission dialog leaves the app "inactive" here, and its "active" event came while starting was set
      if (alive && AppState.currentState !== "background") sub = s;
      else s.remove();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      starting = false;
    }
  };
  const stop = () => {
    sub?.remove();
    sub = null;
  };

  if (AppState.currentState === "active") start();
  const app = AppState.addEventListener("change", (s) => (s === "active" ? start() : s === "background" && stop()));
  return () => {
    alive = false;
    clearInterval(tick);
    stop();
    app.remove();
  };
}

export function useFix(): FixState {
  return useSyncExternalStore(subscribe, getFixState);
}
