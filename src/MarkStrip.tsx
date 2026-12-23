// The confirmation strip after Mark ball (design rules): what was marked, Change club, Undo and where the ball lies.
import { ActionSheetIOS, Pressable, StyleSheet, Text, View } from "react-native";
import type { Lie, Swing } from "@/golf/clubs";
import { swingName } from "@/round/mark";
import type { useMark } from "@/round/useMark";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

// no "green" chip: the map sets that one
const LIES: [Lie, string][] = [["fairway", "Fairway"], ["rough", "Rough"], ["bunker", "Sand"], ["recovery", "Recovery"]];

export function MarkStrip({ marking }: { marking: ReturnType<typeof useMark> }) {
  const { strip, clubs, setClub, setLie, undo } = marking;
  useAnnounce(strip?.text);
  if (!strip) return <Text style={styles.hint}>Tap Mark ball where your ball lies, before you hit.</Text>;

  const changeClub = () => {
    const picks = (clubs ?? []).flatMap((c) =>
      (
        [["full", true], ["chest", c.chestYd], ["waist", c.waistYd], ["knee", c.kneeYd]] as [Swing, unknown][]
      ).flatMap(([swing, has]) => (has ? [{ id: c.id, swing, label: swingName(c.name, swing) }] : [])),
    );
    ActionSheetIOS.showActionSheetWithOptions(
      { title: "Which club did you hit?", options: [...picks.map((p) => p.label), "No club", "Cancel"], cancelButtonIndex: picks.length + 1 },
      (i) => {
        if (i < picks.length) setClub(picks[i].id, picks[i].swing);
        else if (i === picks.length) setClub(null, "full");
      },
    );
  };

  return (
    <View style={styles.strip}>
      <Text style={styles.text}>{strip.text}</Text>
      <View style={styles.row}>
        <Pressable style={styles.button} onPress={changeClub} accessibilityRole="button">
          <Text style={styles.link}>Change club</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={undo} accessibilityRole="button" accessibilityLabel="Undo the last mark">
          <Text style={styles.link}>Undo</Text>
        </Pressable>
      </View>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Where the ball lies">
        {LIES.map(([lie, label]) => {
          const on = strip.latest.lie === lie;
          return (
            <Pressable
              key={lie}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => setLie(lie)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.chipText, on && styles.chipTextOn]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { ...font.regular, fontSize: size.body, color: color.muted, textAlign: "center" },
  strip: { padding: 12, gap: 8, borderRadius: radius.card, backgroundColor: color.done },
  text: { ...font.semibold, fontSize: size.body, color: color.ink },
  row: { flexDirection: "row", gap: 8 },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: "center", borderRadius: radius.small, backgroundColor: color.card },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  chip: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.small,
    borderWidth: 1,
    borderColor: color.green,
    backgroundColor: color.card,
  },
  chipOn: { backgroundColor: color.green },
  chipText: { ...font.semibold, fontSize: size.label, color: color.green },
  chipTextOn: { color: color.onGreen },
});
