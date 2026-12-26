import { type ReactNode, useCallback, useState } from "react";
import { Alert, AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import type { SavedCourse } from "@/data/courses";
import { useCourse, usePastRounds, usePlayingRound, useRoundHoles, useSavedCourses, useSettings } from "@/data/hooks";
import { endRound, type PlayingRound, roundIsOld } from "@/data/rounds";
import type { PastRound } from "@/data/scores";
import { holeDrawing } from "@/geo/holeDrawing";
import { indexText } from "@/golf/indexText";
import { handicapSummary, indexTrend } from "@/golf/roundStrokes";
import { averageScore, toParText, totals } from "@/golf/score";
import { HolePicture } from "@/HoleDrawing";
import { Chevron, Sliders } from "@/Icons";
import { ScoreMark } from "@/ScoreMark";
import { showScorecard } from "@/showScorecard";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

// the big numbers grow with Dynamic Type only this far
const BIG_MAX_SCALE = 1.3;

// Home: the round to resume or start, the index, the last round and the saved courses.
export default function Play() {
  const { data: courses, error } = useSavedCourses();
  const { data: playing, error: playingError } = usePlayingRound();
  const { data: rounds, error: roundsError } = usePastRounds();
  const { data: settings } = useSettings();
  useAnnounce(error && "Saved courses couldn't be read. Close the app and open it again.");
  useAnnounce(roundsError && "Past rounds couldn't be read. Nothing was deleted.");
  const now = useNow();

  // wait for all three, so the top card doesn't swap under a thumb
  const ready = courses && (rounds || roundsError) && (playing !== undefined || playingError);
  const lastHere = rounds?.find((r) => courses?.some((c) => c.id === r.course_ref_id));
  const hero = courses?.find((c) => c.id === lastHere?.course_ref_id) ?? courses?.[0];
  const others = courses?.filter((c) => c.id !== (playing ? playing.course_ref_id : hero?.id)) ?? [];
  const hour = new Date(now).getHours();

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.header}>
          <View style={styles.shrink}>
            <Text style={styles.date}>{new Date(now).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}
            </Text>
          </View>
          <Link href="/settings" asChild>
            <Pressable style={styles.pill} accessibilityRole="button" accessibilityLabel="Bag and settings">
              <Sliders color={color.green} />
              <Text style={styles.name}>Bag</Text>
            </Pressable>
          </Link>
        </View>

        {!ready ? null : playing ? (
          <ResumeCard round={playing} now={now} />
        ) : hero ? (
          <StartCard course={hero} last={lastHere} now={now} />
        ) : (
          <View style={[styles.card, styles.pad]}>
            <Text style={styles.muted}>No courses yet. Search for one and save it, and it works without signal.</Text>
            <Link href="/search" asChild>
              <Pressable style={styles.primary} accessibilityRole="button">
                <Text style={styles.primaryText}>Find a course</Text>
              </Pressable>
            </Link>
          </View>
        )}

        {playing ? <SoFar round={playing} /> : null}
        {rounds ? <IndexCard rounds={rounds} ghin={settings?.handicapIndex ?? null} /> : null}
        {rounds && !playing ? <Stats rounds={rounds} /> : null}

        {error && (
          <View>
            <Text style={styles.muted}>Saved courses couldn&apos;t be read. Nothing was deleted. Close the app and open it again.</Text>
            <Text selectable style={styles.detail}>{error.message}</Text>
          </View>
        )}
        <View>
          {others.map((c) => (
            <Row key={c.id} href={{ pathname: "/course/[id]", params: { id: c.id } }} name={c.name} detail="Saved" />
          ))}
          {/* with no courses the card above already has this */}
          {courses?.length === 0 && !playing ? null : <Row href="/search" name="Find a course" />}
          <Row href="/rounds" name="Past rounds" detail={rounds?.length ? String(rounds.length) : undefined} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// Play stays mounted under other screens, so the time is re-read on focus and on return from the background
function useNow() {
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const app = AppState.addEventListener("change", (s) => s === "active" && setNow(Date.now()));
      return () => app.remove();
    }, []),
  );
  return now;
}

// The picture of one hole of a course; the drawn stand-in while it loads or when the map has no line for it.
function CourseHole({ courseId, holeNo }: { courseId: string; holeNo?: number }) {
  const { data: course } = useCourse(courseId);
  const holes = course?.features.holes ?? [];
  const hole = holeNo === undefined ? holes.find((h) => h.line.length > 1) : holes.find((h) => h.index === holeNo);
  return <HolePicture hole={course && hole ? holeDrawing(hole, course.features) : null} />;
}

function StartCard({ course, last, now }: { course: SavedCourse; last?: PastRound; now: number }) {
  let played = "Saved · works without signal";
  if (last?.course_ref_id === course.id) {
    const at = new Date(last.started_at);
    const recent = now - at.getTime() < 6 * 86_400_000;
    const when = at.toLocaleDateString([], recent ? { weekday: "long" } : { month: "short", day: "numeric" });
    const { score, holes } = last.total;
    played = `You played here ${recent ? "" : "on "}${when}${holes ? ` · shot ${score}${holes < 18 ? ` over ${holes} holes` : ""}` : ""}`;
  }
  return (
    <View style={styles.card}>
      <CourseHole courseId={course.id} />
      <View style={styles.pad}>
        <View>
          <Text style={styles.course}>{course.name}</Text>
          <Text style={styles.muted}>{played}</Text>
        </View>
        <Link href={{ pathname: "/course/[id]", params: { id: course.id } }} asChild>
          <Pressable style={styles.primary} accessibilityRole="button" accessibilityLabel={`Start round at ${course.name}`}>
            <Text style={styles.primaryText}>Start round</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  );
}

function ResumeCard({ round, now }: { round: PlayingRound; now: number }) {
  const db = useSQLiteContext();
  const { data: holes } = useRoundHoles(round.id);
  const { score, holes: played, toPar } = totals(holes ?? []).total;
  const old = roundIsOld(round, now);
  const resume = (
    <Link href={{ pathname: "/round/[id]", params: { id: round.id } }} asChild>
      <Pressable style={old ? styles.textButton : styles.primary} accessibilityRole="button">
        <Text style={old ? styles.onGreen : styles.primaryText}>Resume on hole {round.current_hole}</Text>
      </Pressable>
    </Link>
  );
  return (
    <View style={[styles.card, styles.resume]}>
      <CourseHole courseId={round.course_ref_id} holeNo={round.current_hole} />
      <View style={styles.pad}>
        <View style={styles.split}>
          <View style={styles.shrink}>
            <Text style={styles.onGreenSmall}>Round in progress</Text>
            <Text style={[styles.course, styles.courseOnGreen]}>{round.course_name}</Text>
          </View>
          {played ? (
            <View style={styles.right} accessible accessibilityLabel={`${toPar === null ? score : toParText(toPar)} through ${played} holes`}>
              <Text style={styles.toPar} maxFontSizeMultiplier={BIG_MAX_SCALE}>{toPar === null ? score : toParText(toPar)}</Text>
              <Text style={styles.onGreenSmall}>{played === 1 ? "1 hole" : `${played} holes`}</Text>
            </View>
          ) : null}
        </View>
        {old ? (
          <>
            <Text style={styles.onGreenSmall}>
              Started {new Date(round.started_at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })} and
              still open. End this round?
            </Text>
            <Pressable
              style={styles.primary}
              onPress={() => endRound(db, round.id).then(() => showScorecard(round.id)).catch((e: Error) => Alert.alert("The round couldn't be ended", e.message))}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText}>End round</Text>
            </Pressable>
          </>
        ) : null}
        {resume}
      </View>
    </View>
  );
}

// The nine you're on, with the scorecard's marks.
function SoFar({ round }: { round: PlayingRound }) {
  const { data: holes } = useRoundHoles(round.id);
  const first = Math.floor((round.current_hole - 1) / 9) * 9;
  const nine = holes?.slice(first, first + 9) ?? [];
  if (!nine.some((h) => h.score !== null)) return null;
  return (
    <View style={[styles.card, styles.pad]}>
      <Text style={styles.label}>So far</Text>
      <View style={styles.strip}>
        {nine.map((h, i) => (
          <View key={i} style={styles.cell} accessible accessibilityLabel={`Hole ${first + i + 1}, ${h.score ?? "no score"}${h.par === null ? "" : `, par ${h.par}`}`}>
            <Text style={styles.detail} maxFontSizeMultiplier={BIG_MAX_SCALE}>{first + i + 1}</Text>
            <View style={styles.markSlot}>
              {h.score === null ? <Text style={styles.muted}>–</Text> : <ScoreMark score={h.score} par={h.par} maxScale={BIG_MAX_SCALE} />}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

// The GHIN index where there is one, else the unofficial estimate; the bars are always the estimate's history.
function IndexCard({ rounds, ghin }: { rounds: PastRound[]; ghin: number | null }) {
  const differentials = rounds.flatMap((r) => (r.differential === null ? [] : [r.differential]));
  const index = ghin ?? handicapSummary(rounds).estimate;
  const trend = indexTrend(differentials);
  const low = Math.min(...trend);
  const spread = Math.max(...trend) - low || 1;
  return (
    <View style={[styles.card, styles.pad]}>
      <View style={styles.split}>
        <View style={styles.shrink}>
          <Text style={styles.label}>{ghin === null ? "App estimate, unofficial" : "Your GHIN index"}</Text>
          {index === null ? null : <Text style={styles.index} maxFontSizeMultiplier={BIG_MAX_SCALE}>{indexText(index)}</Text>}
        </View>
        {trend.length > 1 ? (
          <View
            style={styles.bars}
            accessible
            accessibilityLabel={`App estimate over your last ${trend.length} rounds, from ${indexText(trend[0])} to ${indexText(trend[trend.length - 1])}`}
          >
            {trend.map((v, i) => (
              <View key={i} style={[styles.bar, i === trend.length - 1 && styles.barNow, { height: 24 + ((v - low) / spread) * 30 }]} />
            ))}
          </View>
        ) : null}
      </View>
      <Text style={index === null ? styles.muted : styles.goal}>
        {index === null
          ? `Needs 3 full rounds with rating and slope · ${differentials.length} so far`
          : index < 10
            ? "You're in single digits"
            : `${(index - 9.9).toFixed(1)} to single digits`}
      </Text>
    </View>
  );
}

function Stats({ rounds }: { rounds: PastRound[] }) {
  const last = rounds.find((r) => r.total.holes > 0)?.total;
  if (!last) return null;
  const average = averageScore(rounds.map((r) => r.total));
  const lastLabel = last.holes < 18 ? `last round, ${last.holes} holes` : last.toPar === null ? "last round" : `last round, ${toParText(last.toPar)}`;
  return (
    <View style={styles.stats}>
      <Stat value={String(last.score)} label={lastLabel} />
      {average ? <Stat value={average} label="average score" /> : null}
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={[styles.card, styles.stat]} accessible accessibilityLabel={`${value}, ${label}`}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

function Row({ href, name, detail }: { href: React.ComponentProps<typeof Link>["href"]; name: string; detail?: ReactNode }) {
  return (
    <Link href={href} asChild>
      <Pressable style={styles.row} accessibilityRole="button">
        <Text style={[styles.name, styles.rowName]}>{name}</Text>
        {detail ? <Text style={styles.muted}>{detail}</Text> : null}
        <Chevron color={color.muted} />
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 14 },
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  date: { ...font.semibold, fontSize: size.label, color: color.muted },
  title: { ...font.display, fontSize: size.title, color: color.ink },
  pill: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  card: { backgroundColor: color.card, borderColor: color.line, borderWidth: 1, borderRadius: radius.hero, overflow: "hidden" },
  resume: { backgroundColor: color.green, borderColor: color.green },
  pad: { padding: 16, gap: 10 },
  split: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 8 },
  strip: { flexDirection: "row", alignItems: "flex-start" },
  shrink: { flexShrink: 1 },
  right: { alignItems: "flex-end" },
  course: { ...font.display, fontSize: size.heading, color: color.ink },
  courseOnGreen: { color: color.onGreen },
  onGreen: { ...font.bold, fontSize: size.heading, color: color.onGreen },
  onGreenSmall: { ...font.semibold, fontSize: size.label, color: color.onGreen },
  toPar: { ...font.display, fontSize: size.yardage, color: color.onGreen },
  primary: { minHeight: 56, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  textButton: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  cell: { flex: 1, alignItems: "center", gap: 6 },
  // one height for every mark, so the hole numbers line up
  markSlot: { minHeight: 36, justifyContent: "center" },
  label: { ...font.semibold, fontSize: size.label, color: color.muted },
  index: { ...font.display, fontSize: size.index, color: color.ink },
  goal: { ...font.bold, fontSize: size.label, color: color.green },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginBottom: 8 },
  bar: { width: 14, borderRadius: 3, backgroundColor: color.chart },
  barNow: { backgroundColor: color.green },
  stats: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, paddingHorizontal: 14, paddingVertical: 12 },
  statValue: { ...font.display, fontSize: size.title, color: color.ink },
  row: { minHeight: 52, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: color.line },
  rowName: { flex: 1 },
  name: { ...font.semibold, fontSize: size.body, color: color.ink },
  muted: { ...font.regular, fontSize: size.body, color: color.muted },
  detail: { ...font.regular, fontSize: size.label, color: color.muted },
});
