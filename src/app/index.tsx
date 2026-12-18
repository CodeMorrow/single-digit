import { useCallback, useState } from "react";
import { Alert, AppState, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { usePlayingRound, useSavedCourses } from "@/data/hooks";
import { endRound, type PlayingRound, roundIsOld } from "@/data/rounds";
import { color } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

// Play: resume card, search and saved courses.
export default function Play() {
  const { data: courses, error } = useSavedCourses();
  useAnnounce(error && "Saved courses couldn't be read. Close the app and open it again.");
  const { data: playing } = usePlayingRound();
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <Text style={styles.title}>Play</Text>
      {playing ? <ResumeCard round={playing} /> : null}
      <Link href="/search" asChild>
        <Pressable style={styles.search} accessibilityRole="button">
          <Text style={styles.searchText}>Search courses</Text>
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
      <FlatList
        data={courses ?? []}
        keyExtractor={(c) => c.id}
        ListEmptyComponent={
          courses && <Text style={styles.muted}>No courses yet. Search for one and save it, and it works without signal.</Text>
        }
        renderItem={({ item }) => (
          <Link href={{ pathname: "/course/[id]", params: { id: item.id } }} asChild>
            <Pressable style={styles.row} accessibilityRole="button" accessibilityLabel={`${item.name}, saved, ${mb(item.bytes)}`}>
              <Text style={styles.rowName}>{item.name}</Text>
              <Text style={styles.muted}>Saved · {mb(item.bytes)} ›</Text>
            </Pressable>
          </Link>
        )}
      />
    </SafeAreaView>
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
        <Text style={styles.resumeSub}>{round.course_name} ›</Text>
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
      <Pressable style={styles.primary} onPress={() => endRound(db, round.id).catch((e: Error) => Alert.alert("The round couldn't be ended", e.message))} accessibilityRole="button">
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
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  primary: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.ink,
  },
  resume: { minHeight: 60, borderRadius: 14, padding: 14, justifyContent: "center", backgroundColor: color.green },
  primaryText: { fontSize: 17, fontWeight: "700", color: color.onInk },
  resumeText: { fontSize: 17, fontWeight: "700", color: color.onGreen },
  resumeSub: { fontSize: 14, color: color.onGreen },
  screen: { flex: 1, backgroundColor: color.paper, paddingHorizontal: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "700", color: color.ink, marginTop: 8 },
  search: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  searchText: { fontSize: 15, color: color.muted },
  heading: { fontSize: 15, fontWeight: "700", color: color.ink },
  muted: { fontSize: 14, color: color.muted },
  detail: { fontSize: 12, color: color.muted },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  rowName: { fontSize: 15, fontWeight: "600", color: color.ink, flexShrink: 1 },
});
