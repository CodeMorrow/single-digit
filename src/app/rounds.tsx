import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Link, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePastRounds } from "@/data/hooks";
import type { PastRound } from "@/data/scores";
import { toParText } from "@/golf/score";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

export default function PastRounds() {
  const { data: rounds, error } = usePastRounds();
  useAnnounce(error && "Past rounds couldn't be read. Nothing was deleted.");
  if (error) {
    return (
      <SafeAreaView style={[styles.screen, styles.body]} edges={["bottom"]}>
        <Text style={styles.muted}>Past rounds couldn&apos;t be read. Nothing was deleted. Close the app and open it again.</Text>
        <Text selectable style={styles.muted}>{error.message}</Text>
      </SafeAreaView>
    );
  }
  if (!rounds) return null;
  return (
    <SafeAreaView style={styles.screen} edges={["bottom"]}>
      <FlatList
        data={rounds}
        keyExtractor={(r) => r.id}
        contentContainerStyle={styles.body}
        renderItem={({ item }) => <Item round={item} />}
        ListEmptyComponent={
          <View style={styles.card}>
            <Text style={styles.name} accessibilityRole="header">No rounds yet</Text>
            <Text style={styles.muted}>Rounds you finish show up here.</Text>
            <Pressable onPress={() => router.dismissTo("/")} style={styles.button} accessibilityRole="button">
              <Text style={styles.link}>Go to Play</Text>
            </Pressable>
          </View>
        }
      />
    </SafeAreaView>
  );
}

// "+9 · 9 holes": says how many holes the score covers when short of the card's 18 or 9, and to par when some have no par.
function detail({ started_at, total }: PastRound) {
  const date = new Date(started_at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  const { holes, parHoles, toPar } = total;
  if (!holes) return `${date} · not scored`;
  const covers = holes === 18 ? "" : ` · ${holes} ${holes === 1 ? "hole" : "holes"}`;
  const par = toPar === null ? "" : ` · ${toParText(toPar)}${parHoles < holes ? ` on ${parHoles}` : ""}`;
  return `${date}${par}${covers}`;
}

function Item({ round }: { round: PastRound }) {
  return (
    <Link href={{ pathname: "/scorecard/[id]", params: { id: round.id, from: "rounds" } }} asChild>
      <Pressable style={styles.row} accessibilityRole="button">
        <View style={styles.text}>
          <Text style={styles.name}>{round.course_name}</Text>
          <Text style={styles.muted}>{detail(round)}</Text>
        </View>
        <Text style={styles.score} maxFontSizeMultiplier={1.4}>{round.total.holes ? round.total.score : "–"}</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  body: { padding: 16, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, padding: 14, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  text: { flex: 1, gap: 2 },
  card: { gap: 10, padding: 18, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  button: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radius.card, borderWidth: 1, borderColor: color.green },
  name: { ...font.semibold, fontSize: size.body, color: color.ink },
  muted: { ...font.regular, fontSize: size.label, color: color.muted },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  score: { ...font.display, fontSize: size.title, color: color.ink, fontVariant: ["tabular-nums"] },
});
