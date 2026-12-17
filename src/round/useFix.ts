// Live GPS for the Round screen. Foreground only: the phone may lock (no keep-awake), so the watch stops when the app
// goes to the background and starts again when it's active; until a new fix arrives the old one ages into "stale".
import { useEffect, useState } from "react";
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

export function useFix(): FixState {
  const [state, setState] = useState<Omit<FixState, "now">>({
    allowed: null,
    precise: true,
    fix: null,
  });
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    let alive = true;
    let sub: Location.LocationSubscription | null = null;
    let starting = false;
    const onError = (reason: string) => alive && setState((s) => ({ ...s, error: reason }));

    const start = async () => {
      if (sub || starting) return;
      starting = true;
      try {
        // Asked again on each return, so a change made in Settings (location, Precise Location) is picked up.
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!alive) return;
        setState((s) => ({
          ...s,
          allowed: perm.granted,
          precise: perm.ios?.accuracy !== "reduced",
          error: undefined,
        }));
        if (!perm.granted) return;
        const s = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, distanceInterval: 1 },
          (l) =>
            alive &&
            setState((st) => ({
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
        // the app may have gone to the background (or the screen closed) while this was starting. Not "=== active":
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
      stop();
      app.remove();
    };
  }, []);

  return { ...state, now };
}
