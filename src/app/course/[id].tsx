import { useState } from "react";
import { ActionSheetIOS, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { Chevron } from "@/Icons";
import { removeCourse } from "@/data/courses";
import { fetchHeights, heightsFailure, holesWithoutHeights } from "@/data/elevation";
import { failText } from "@/failText";
import { useCourse, usePastRounds, usePlayingRound, useSettings, useTeeSets } from "@/data/hooks";
import { teeOff } from "@/data/rounds";
import type { TeeSet } from "@/data/teeSets";
import { handicapSummary } from "@/golf/roundStrokes";
import { pickTee, strokesToday } from "@/golf/teePick";
import { color, font, radius, size, teeColours } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

// Course: what was saved, Tee off (or Resume), Remove from phone (blocked while a round here plays).
export default function Course() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const { data: course, error } = useCourse(id);
  const { data: playing, error: playingError } = usePlayingRound();
  const { data: tees, error: teesError } = useTeeSets(id);
  const { data: settings, error: settingsError } = useSettings();
  const { data: rounds, error: roundsError } = usePastRounds();
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  useAnnounce(failed);
  const stopped = course && !course.fetching ? heightsFailure(course.id) : undefined;
  const heightsNote = stopped ? `Heights stopped. ${failText(stopped, "Getting heights", "heights server")}` : undefined;
  useAnnounce(heightsNote);
  useAnnounce(playingError ? "Open rounds couldn't be read. Close the app and open it again." : undefined);
  useAnnounce(teesError ? "Tee sets couldn't be read. Close the app and open it again." : undefined);
  useAnnounce(settingsError ? "Settings couldn't be read. Close the app and open it again." : undefined);
  const editTee = (tee?: string) => router.push({ pathname: "/course/[id]/tee-set", params: { id, tee } });
  const remove = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Remove ${course?.name ?? "this course"} from this phone?`,
        message:
          "The map and yardages for this course are deleted. Rounds played here stay. You can save it again from Find a course when you have signal.",
        options: ["Remove from phone", "Keep it"],
        cancelButtonIndex: 1,
      },
      async (i) => {
        if (i !== 0) return;
        try {
          await removeCourse(db, id);
          router.back();
        } catch (e) {
          setFailed(`The course couldn't be removed: ${(e as Error).message}`);
        }
      },
    );

  if (error)
    return (
      <View style={styles.pad}>
        <Text style={styles.body}>This course couldn&apos;t be read. Go back and open it again; if it still fails, remove it from the phone and save it again from Find a course.</Text>
        <Text selectable style={styles.detail}>
          {error.message}
        </Text>
        {/* a damaged saved map would otherwise block the only way to delete it */}
        <Pressable onPress={remove} style={styles.textButton} accessibilityRole="button">
          <Text style={styles.link}>Remove from phone</Text>
        </Pressable>
        {failed ? <Text style={styles.muted}>{failed}</Text> : null}
      </View>
    );
  if (course === undefined) return null;
  if (course === null) return <Text style={[styles.body, styles.pad]}>This course isn&apos;t on the phone any more.</Text>;

  const { holes, greens } = course.features;
  const mapped = holes.filter((h) => h.greenId).length;
  const coverage =
    holes.some((h) => h.line.length) // placeholder holes (stand-ins for unmapped ones) have no line
      ? `${holes.length} holes mapped${mapped < holes.length ? ` · ${holes.length - mapped} without a green` : ""}`
      : greens.length > 0
        ? "Greens only: no hole lines mapped yet"
        : "Not mapped: no holes or greens in OpenStreetMap";

  const withLines = holes.filter((h) => h.line.length).length;
  const have = withLines - holesWithoutHeights(holes, course.heights).length;
  const getRest = () => fetchHeights(db, course.id, course.features).catch(() => {}); // a stop shows as heightsNote

  const { suggested, tee } = pickTee(tees ?? [], settings?.driveYd ?? null, picked);
  const mapPars = holes.map((h) => h.par ?? null);
  // the mock has one link for both, so with a tee picked it asks which
  const addOrFix = () =>
    tee
      ? ActionSheetIOS.showActionSheetWithOptions(
          { options: [`Fix ${tee.name} tees`, "Add a tee set", "Cancel"], cancelButtonIndex: 2 },
          (i) => (i === 0 ? editTee(tee.id) : i === 1 ? editTee() : undefined),
        )
      : editTee();

  const openRound = (roundId: string) => router.push({ pathname: "/round/[id]", params: { id: roundId } });
  const start = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      openRound(await teeOff(db, course.id, mapPars, tee?.id));
    } catch (e) {
      // most likely a round opened elsewhere a moment ago: the button turns into Resume when the hook re-reads
      setFailed(`The round couldn't start: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const playingHere = playing?.course_ref_id === course.id;
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.pad}>
        <Text style={styles.title}>{course.name}</Text>
        <View style={styles.card}>
          <Text style={styles.body}>{coverage}</Text>
          <Text style={styles.muted}>Saved · {mb(course.bytes)} · works without signal</Text>
          {course.fetching ? (
            <Text style={styles.muted}>Heights {Math.min(have + 1, withLines)} of {withLines}…</Text>
          ) : have < withLines ? (
            <>
              <Text style={styles.muted}>Heights for {have} of {withLines} holes</Text>
              {heightsNote ? <Text style={styles.muted}>{heightsNote}</Text> : null}
              <Pressable onPress={getRest} style={styles.textButton} accessibilityRole="button">
                <Text style={styles.link}>Get the rest</Text>
              </Pressable>
            </>
          ) : null}
        </View>
        <Text style={styles.heading} accessibilityRole="header">Tees</Text>
        {teesError ? <Text style={styles.muted}>Tee sets couldn&apos;t be read. Close the app and open it again.</Text> : null}
        <View style={styles.tees} accessibilityRole="radiogroup" accessibilityLabel="Tee set">
          {tees?.map((t) => (
            <TeeRow key={t.id} tee={t} on={t.id === tee?.id} suggested={t.id === suggested?.id} onPress={() => setPicked(t.id)} />
          ))}
        </View>
        <Pressable onPress={addOrFix} style={styles.dashed} accessibilityRole="button">
          <Text style={[styles.link, styles.grow]}>{tees?.length ? "Add or fix a tee set" : "Add a tee set"}</Text>
          <Chevron color={color.green} />
        </Pressable>
        {tee && !playingHere ? (
          <>
            <Text style={styles.heading} accessibilityRole="header">Before you play</Text>
            <View style={styles.card}>
              {settingsError || (roundsError && settings?.handicapIndex == null) ? (
                <Text style={styles.muted}>Your index couldn&apos;t be read. Close the app and open it again.</Text>
              ) : settings && (settings.handicapIndex !== null || rounds) ? (
                <View style={styles.line} accessible>
                  <Text style={styles.muted}>Your strokes today</Text>
                  <Text style={styles.strong}>{strokesToday(tee, mapPars, settings.handicapIndex ?? handicapSummary(rounds ?? []).estimate)}</Text>
                </View>
              ) : null}
            </View>
          </>
        ) : null}
        {playingHere ? (
          <Text style={styles.muted}>Remove from phone is off while a round on this course is open.</Text>
        ) : (
          <Pressable onPress={remove} style={styles.textButton} accessibilityRole="button">
            <Text style={styles.link}>Remove from phone</Text>
          </Pressable>
        )}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={styles.footer}>
        {failed ? <Text style={styles.muted}>{failed}</Text> : null}
        {playingError ? (
          <>
            <Text style={styles.muted}>Open rounds couldn&apos;t be read. Close the app and open it again.</Text>
            <Text selectable style={styles.detail}>
              {playingError.message}
            </Text>
          </>
        ) : null}
        {playing && !playingHere ? (
          <Text style={styles.muted}>Your open round is at {playing.course_name}.</Text>
        ) : null}
        <Pressable
          style={[styles.primary, busy && styles.busy]}
          onPress={playing ? () => openRound(playing.id) : start}
          disabled={busy || playing === undefined || (!tees && !teesError) || (!settings && !settingsError)}
          accessibilityRole="button"
        >
          <Text style={styles.primaryText}>{playing ? `Resume on hole ${playing.current_hole}` : holes.length ? `Tee off on ${holes[0].index}` : "Tee off"}</Text>
        </Pressable>
        <Text style={styles.attribution}>Course data © OpenStreetMap contributors</Text>
      </SafeAreaView>
    </View>
  );
}

function TeeRow({ tee, on, suggested, onPress }: { tee: TeeSet; on: boolean; suggested: boolean; onPress: () => void }) {
  const card = tee.rating !== null && tee.slope !== null ? `${tee.rating} / ${tee.slope}` : "Add rating and slope";
  const detail = suggested ? `${card} · fits your drives` : card;
  const yards = tee.yards.toLocaleString("en-US");
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tee, on && styles.teeOn]}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${tee.name} tees, ${yards} yards, ${detail}${suggested ? ", suggested" : ""}`}
    >
      <View style={[styles.swatch, { backgroundColor: teeColours.find(([name]) => name === tee.colour)?.[1] }]} />
      <View style={styles.grow}>
        <Text style={styles.strong}>
          {tee.name} {suggested ? <Text style={styles.tag}>Suggested</Text> : null}
        </Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <Text style={styles.yards}>{yards}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.paper,
  },
  primary: {
    minHeight: 56,
    borderRadius: radius.card,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.ink,
  },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  busy: { opacity: 0.6 },
  textButton: { minHeight: 44, justifyContent: "center" },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  pad: { padding: 20, gap: 14 },
  heading: { ...font.bold, fontSize: size.body, color: color.ink },
  tees: { gap: 8 },
  tee: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.card, borderWidth: 2, borderColor: color.line, backgroundColor: color.card },
  teeOn: { borderColor: color.green },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: color.muted },
  strong: { ...font.semibold, fontSize: size.body, color: color.ink },
  tag: { ...font.semibold, fontSize: size.label, color: color.green },
  yards: { ...font.display, fontSize: size.heading, color: color.ink },
  dashed: { minHeight: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, borderRadius: radius.small, borderWidth: 1, borderStyle: "dashed", borderColor: color.green },
  line: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  grow: { flex: 1 },
  title: { ...font.display, fontSize: size.title, color: color.ink },
  card: { backgroundColor: color.card, borderColor: color.line, borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 6 },
  body: { ...font.regular, fontSize: size.body, color: color.ink },
  muted: { ...font.regular, fontSize: size.body, color: color.muted },
  detail: { ...font.regular, fontSize: size.label, color: color.muted },
  attribution: { ...font.regular, fontSize: size.caption, color: color.muted },
});
