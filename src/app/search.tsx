import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, FlatList, Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useNavigation } from "expo-router";
import * as Location from "expo-location";
import { useSQLiteContext } from "expo-sqlite";
import { courseKey, saveCourse } from "@/data/courses";
import { fetchHeights } from "@/data/elevation";
import { useSavedCourses } from "@/data/hooks";
import { distanceM, type LonLat } from "@/geo/geo";
import { FetchError } from "@/sources/fetchJson";
import { failText } from "@/failText";
import { findPlace } from "@/sources/nominatim";
import { fetchCourse, searchCourses } from "@/sources/overpass";
import type { CourseHit } from "@/sources/osm";
import { Chevron } from "@/Icons";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

type Stage = "fetching" | "reading" | "saving";
const STAGES: Stage[] = ["fetching", "reading", "saving"];
const STAGE_TEXT: Record<Stage, string> = { fetching: "Getting the map…", reading: "Reading holes and greens…", saving: "Saving…" };

const keyOf = (h: CourseHit) => {
  const k = courseKey(h.refs);
  return `${k.osmType}/${k.osmId}`;
};
/** A first fix indoors can take minutes; past this, say location isn't available (Claude's number). */
const FIX_TIMEOUT_MS = 10_000;
const timeout = (ms: number) => new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no location fix")), ms));

const miles = (a: LonLat, b: LonLat) => `${(distanceM(a, b) / 1609.344).toFixed(1)} mi`;

export default function Search() {
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const { data: saved } = useSavedCourses();
  const savedId = new Map((saved ?? []).map((c) => [`${c.osm_type}/${c.osm_id}`, c.id]));
  const [text, setText] = useState("");
  const [origin, setOrigin] = useState<{ center: LonLat; place?: string } | null>(null);
  const [hits, setHits] = useState<CourseHit[]>([]);
  const [status, setStatus] = useState<string | null>("Finding courses near you…");
  useAnnounce(status);
  // "off": no permission, Settings can fix it; "noFix": allowed but no position came (indoors, or GPS slow to start)
  const [location, setLocation] = useState<"off" | "noFix" | null>(null);
  const locationNote =
    location === "off"
      ? "Location is off, so courses near you can't be listed. Search by course or town instead."
      : location === "noFix"
        ? "Couldn't find where you are yet, so courses near you can't be listed. Search by course or town instead."
        : null;
  useAnnounce(locationNote);
  const [saving, setSaving] = useState<Record<string, Stage | { error: string }>>({});
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const latest = useRef(0); // only the newest search may set the list
  const inFlight = useRef(new Set<string>()); // a double tap can't start two saves

  const searchAt = useCallback(async (n: number, center: LonLat, place?: string) => {
    setRetry(null);
    setStatus(place ? `Finding courses near ${place}…` : "Finding courses near you…");
    try {
      const found = await searchCourses(center);
      if (n !== latest.current) return;
      found.sort((a, b) => distanceM(center, a.center) - distanceM(center, b.center));
      setOrigin({ center, place });
      setHits(found);
      setStatus(found.length ? null : "No golf courses within 25 miles.");
    } catch (e) {
      if (n !== latest.current) return;
      setStatus(failText(e, "Search"));
      setRetry(() => () => searchAt(++latest.current, center, place));
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { granted } = await Location.requestForegroundPermissionsAsync();
        if (!granted) {
          if (latest.current > 0) return; // a place search already started
          setLocation("off");
          return setStatus(null);
        }
        const pos =
          (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ??
          (await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), timeout(FIX_TIMEOUT_MS)]));
        if (latest.current > 0) return; // a place search started while the fix was coming
        const n = ++latest.current;
        await searchAt(n, [pos.coords.longitude, pos.coords.latitude]);
      } catch {
        if (latest.current > 0) return; // a place search already started
        setLocation("noFix");
        setStatus(null);
      }
    })();
  }, [searchAt]);

  // Nominatim on submit only (its policy bans type-ahead).
  async function submit() {
    const q = text.trim();
    if (!q) return;
    const n = ++latest.current;
    setRetry(null);
    setStatus(`Looking up "${q}"…`);
    try {
      const place = await findPlace(q);
      if (n !== latest.current) return;
      if (!place) return setStatus(`Nothing found for "${q}". Try a town or the course's full name.`);
      await searchAt(n, place.center, place.name.split(",")[0]);
    } catch (e) {
      if (n !== latest.current) return;
      setStatus(failText(e, "Search"));
      setRetry(() => submit);
    }
  }

  async function save(hit: CourseHit) {
    const key = keyOf(hit);
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    const stage = (s: Stage) => setSaving((m) => ({ ...m, [key]: s }));
    const fail = (error: string) => {
      setSaving((m) => ({ ...m, [key]: { error } }));
      AccessibilityInfo.announceForAccessibility(error);
    };
    try {
      stage("fetching");
      let geo;
      try {
        geo = await fetchCourse(hit, stage);
      } catch (e) {
        return fail(e instanceof FetchError ? failText(e, "Saving a course") : "This course's map couldn't be read, so it wasn't saved.");
      }
      stage("saving");
      try {
        const id = await saveCourse(db, hit, geo);
        // the map works offline now; heights follow hole by hole, and a stop shows with its reason on the Course screen
        fetchHeights(db, id, geo).catch(() => {});
        // a save can take a minute; if Search was left meanwhile, don't open over wherever the user is now (a round, say)
        if (navigation.isFocused()) router.push({ pathname: "/course/[id]", params: { id } });
        setSaving(({ [key]: _, ...rest }) => rest); // the row shows Saved
      } catch {
        fail("Couldn't save to the phone. Check there's free storage, then try again.");
      }
    } finally {
      inFlight.current.delete(key);
    }
  }

  // Typing filters courses near you; a place search lists everything near that place.
  const shown = origin?.place ? hits : hits.filter((h) => (h.name ?? "").toLowerCase().includes(text.trim().toLowerCase()));

  return (
    <View style={styles.screen}>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        onSubmitEditing={submit}
        placeholder="Course name or town"
        placeholderTextColor={color.muted}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="while-editing"
        accessibilityLabel="Find a course"
      />
      {locationNote && (
        <View style={styles.note}>
          <Text style={styles.body}>{locationNote}</Text>
          {location === "off" && (
            <Pressable style={styles.secondary} onPress={() => Linking.openSettings()} accessibilityRole="button">
              <Text style={styles.secondaryText}>Open Settings</Text>
            </Pressable>
          )}
        </View>
      )}
      {status && <Text style={styles.muted}>{status}</Text>}
      {retry && (
        <Pressable style={[styles.secondary, styles.start]} onPress={retry} accessibilityRole="button">
          <Text style={styles.secondaryText}>Try again</Text>
        </Pressable>
      )}
      {origin?.place && <Text style={styles.muted}>Near {origin.place}</Text>}
      <FlatList
        data={shown}
        keyExtractor={keyOf}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          hits.length > 0 ? <Text style={styles.muted}>No course near you matches. Press Search to look farther.</Text> : undefined
        }
        renderItem={({ item }) => {
          const key = keyOf(item);
          const id = savedId.get(key);
          const s = saving[key];
          const busy = typeof s === "string" && !id;
          const name = item.name ?? "Unnamed course";
          const facts = [origin && miles(origin.center, item.center), item.holesTag && `${item.holesTag} holes`].filter(Boolean).join(" · ");
          return (
            <View style={styles.row}>
              <View style={styles.rowTop}>
                <View style={styles.rowText}>
                  <Text style={styles.rowName}>{name}</Text>
                  {facts !== "" && <Text style={styles.muted}>{facts}</Text>}
                </View>
                {id ? (
                  <Pressable
                    style={styles.secondary}
                    onPress={() => router.push({ pathname: "/course/[id]", params: { id } })}
                    accessibilityRole="button"
                    accessibilityLabel={`${name}, saved. Open`}
                  >
                    <Text style={styles.secondaryText}>Saved</Text>
                    <Chevron color={color.green} />
                  </Pressable>
                ) : (
                  <Pressable
                    style={styles.secondary}
                    disabled={busy}
                    onPress={() => save(item)}
                    accessibilityRole="button"
                    accessibilityLabel={busy ? `Saving ${name}` : s ? `Try again, save ${name}` : `Save ${name}`}
                    accessibilityState={{ busy, disabled: busy }}
                  >
                    <Text style={styles.secondaryText}>{busy ? "Saving" : s ? "Try again" : "Save"}</Text>
                  </Pressable>
                )}
              </View>
              {busy && (
                <View accessibilityRole="progressbar" accessibilityLabel={STAGE_TEXT[s]}>
                  <View style={styles.track}>
                    <View style={[styles.bar, { width: `${((STAGES.indexOf(s) + 1) / STAGES.length) * 100}%` }]} />
                  </View>
                  <Text style={styles.muted}>{STAGE_TEXT[s]}</Text>
                </View>
              )}
              {typeof s === "object" && !id && (
                <View style={styles.note}>
                  <Text style={styles.body}>{s.error}</Text>
                </View>
              )}
            </View>
          );
        }}
      />
      <Text style={styles.attribution}>Course data © OpenStreetMap contributors</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper, paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
    ...font.regular, fontSize: size.body,
    color: color.ink,
  },
  note: { backgroundColor: color.note, borderColor: color.noteBorder, borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 10 },
  body: { ...font.regular, fontSize: size.body, color: color.ink },
  muted: { ...font.regular, fontSize: size.body, color: color.muted },
  row: { paddingVertical: 10, gap: 8, borderBottomWidth: 1, borderBottomColor: color.line },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowName: { ...font.semibold, fontSize: size.body, color: color.ink },
  secondary: {
    flexDirection: "row",
    gap: 8,
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.small,
    borderWidth: 1,
    borderColor: color.green,
  },
  secondaryText: { ...font.semibold, fontSize: size.body, color: color.green },
  start: { alignSelf: "flex-start" },
  track: { height: 6, borderRadius: 3, backgroundColor: color.line, overflow: "hidden", marginBottom: 4 },
  bar: { height: 6, backgroundColor: color.green },
  attribution: { ...font.regular, fontSize: size.caption, color: color.muted },
});
