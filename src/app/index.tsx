import { useCallback, useState } from "react";
import { Alert, AppState, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { usePlayingRound, useSavedCourses, useSettings } from "@/data/hooks";
import { endRound, type PlayingRound, roundIsOld } from "@/data/rounds";
import { indexText } from "@/golf/indexText";
import { Chevron, Sliders } from "@/Icons";
import { showScorecard } from "@/showScorecard";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

// Play: resume card, search and saved courses.
export default function Play() {
  const { data: courses, error } = useSavedCourses();
  useAnnounce(error && "Saved courses couldn't be read. Close the app and open it again.");
  const { data: playing } = usePlayingRound();
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <FlatList
        // everything above the courses scrolls with them: at large text it is taller than the screen
        ListHeaderComponent={
          <View style={styles.top}>
            <View style={styles.header}>
              <Text style={styles.title}>Play</Text>
              <IndexPill />
            </View>
            {playing ? <ResumeCard round={playing} /> : null}
            <Link href="/search" asChild>
              <Pressable style={styles.search} accessibilityRole="button">
                <Text style={styles.searchText}>Find a course</Text>
              </Pressable>
            </Link>
            <Link href="/rounds" asChild>
              <Pressable style={styles.row} accessibilityRole="button">
                <Text style={[styles.rowName, styles.rowLabel]}>Past rounds</Text>
                <Chevron color={color.green} />
              </Pressable>
            </Link>
            <Text style={styles.heading}>Saved on this phone</Text>
            {error && (
              <>
                <Text style={styles.muted}>Saved courses couldn&apos;t be read. Nothing was deleted. Close the app and open it again.</Text>
                <Text selectable style={styles.detail}>
                  {error.message}
                </Text>
              </>
            )}
          </View>
        }
        data={courses ?? []}
        keyExtractor={(c) => c.id}
        ListEmptyComponent={
          courses && <Text style={styles.muted}>No courses yet. Search for one and save it, and it works without signal.</Text>
        }
        renderItem={({ item }) => (
          <Link href={{ pathname: "/course/[id]", params: { id: item.id } }} asChild>
            <Pressable style={styles.row} accessibilityRole="button" accessibilityLabel={`${item.name}, saved, ${mb(item.bytes)}`}>
              <Text style={[styles.rowName, styles.rowLabel]}>{item.name}</Text>
              <View style={styles.trail}>
                <Text style={[styles.muted, styles.shrink]}>Saved · {mb(item.bytes)}</Text>
                <Chevron color={color.muted} />
              </View>
            </Pressable>
          </Link>
        )}
      />
    </SafeAreaView>
  );
}

// The way into Bag and settings. Shows the GHIN index, a dash with none (or while it can't be read).
function IndexPill() {
  const { data } = useSettings();
  const index = data?.handicapIndex ?? null;
  const text = index === null ? "–" : indexText(index);
  return (
    <Link href="/settings" asChild>
      <Pressable style={styles.pill} accessibilityRole="button" accessibilityLabel={index !== null ? `Index ${text}. Bag and settings` : data ? "No index set. Bag and settings" : "Bag and settings"}>
        <Text style={styles.muted}>
          Index <Text style={styles.pillValue}>{text}</Text>
        </Text>
        <Sliders color={color.green} />
      </Pressable>
    </Link>
  );
}

function ResumeCard({ round }: { round: PlayingRound }) {
  const db = useSQLiteContext();
  // Play stays mounted under other screens, so the 12 h check is redone on focus and on return from the background
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const app = AppState.addEventListener("change", (s) => s === "active" && setNow(Date.now()));
      return () => app.remove();
    }, []),
  );
  const open = (
    <Link href={{ pathname: "/round/[id]", params: { id: round.id } }} asChild>
      <Pressable style={styles.resume} accessibilityRole="button">
        <Text style={styles.resumeText}>Resume on hole {round.current_hole}</Text>
        <View style={styles.trail}>
          <Text style={[styles.resumeSub, styles.shrink]}>{round.course_name}</Text>
          <Chevron color={color.onGreen} />
        </View>
      </Pressable>
    </Link>
  );
  if (!roundIsOld(round, now)) return open;
  const started = new Date(round.started_at).toLocaleString([], {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <View style={styles.card}>
      <Text style={styles.rowName}>End this round?</Text>
      <Text style={styles.muted}>
        Your round at {round.course_name} started {started} and is still open.
      </Text>
      <Pressable style={styles.primary} onPress={() => endRound(db, round.id).then(() => showScorecard(round.id)).catch((e: Error) => Alert.alert("The round couldn't be ended", e.message))} accessibilityRole="button">
        <Text style={styles.primaryText}>End round</Text>
      </Pressable>
      {open}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderColor: color.line,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: 14,
    gap: 10,
  },
  primary: {
    minHeight: 52,
    borderRadius: radius.card,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.ink,
  },
  resume: { minHeight: 60, borderRadius: radius.card, padding: 14, justifyContent: "center", backgroundColor: color.green },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  resumeText: { ...font.bold, fontSize: size.button, color: color.onGreen },
  resumeSub: { ...font.regular, fontSize: size.body, color: color.onGreen },
  screen: { flex: 1, backgroundColor: color.paper, paddingHorizontal: 20 },
  top: { gap: 14, marginBottom: 14 },
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 },
  title: { ...font.display, fontSize: size.title, color: color.ink },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  pillValue: { ...font.bold, color: color.ink },
  search: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  searchText: { ...font.regular, fontSize: size.body, color: color.muted },
  heading: { ...font.bold, fontSize: size.body, color: color.ink },
  muted: { ...font.regular, fontSize: size.body, color: color.muted },
  detail: { ...font.regular, fontSize: size.label, color: color.muted },
  // wraps: at large text the size line takes the whole width and would squeeze the name to nothing
  row: {
    minHeight: 52,
    paddingVertical: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 8,
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  trail: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  shrink: { flexShrink: 1 },
  // a long name wraps beside the size; without a basis the whole size line would drop below it
  rowLabel: { flexGrow: 1, flexBasis: 150 },
  rowName: { ...font.semibold, fontSize: size.body, color: color.ink, flexShrink: 1 },
});
