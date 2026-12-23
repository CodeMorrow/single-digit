import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert, AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { usePastRounds, useSettings } from "@/data/hooks";
import { atDriveEnd, indexSaver, setSetting, type Settings, steppedDrive, typedIndex } from "@/data/settings";
import { indexText } from "@/golf/indexText";
import { handicapSummary } from "@/golf/roundStrokes";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const failed = (e: Error) => Alert.alert("That couldn't be saved", `Try again. If it keeps failing, close the app and open it again.\n\n${e.message}`);

export default function SettingsScreen() {
  const { data, error } = useSettings();
  useAnnounce(error && "Settings couldn't be read. Nothing was deleted.");
  if (error) {
    return (
      <SafeAreaView style={[styles.screen, styles.body]} edges={["bottom"]}>
        <Text style={styles.note}>Settings couldn&apos;t be read. Nothing was deleted. Close the app and open it again.</Text>
        <Text selectable style={styles.note}>{error.message}</Text>
      </SafeAreaView>
    );
  }
  return data ? <Form saved={data} /> : null;
}

// The fields start from what's saved and are the source of truth while the screen is open.
function Form({ saved }: { saved: Settings }) {
  const db = useSQLiteContext();
  const [text, setText] = useState(saved.handicapIndex === null ? "" : indexText(saved.handicapIndex));
  const [drive, setDrive] = useState(saved.driveYd);
  const [editing, setEditing] = useState(false);
  const typed = useRef(text);
  // left out if the rounds can't be read; Past rounds says so
  const { estimate, used } = handicapSummary(usePastRounds().data ?? []);
  const [save] = useState(() => indexSaver(db, saved.handicapIndex, failed));

  // The index is saved when the field is left, not per keystroke, so "5" isn't kept on the way to "55". Going back
  // or leaving the app with the keyboard up may not end editing first.
  const saveIndex = useCallback(() => void save(typed.current), [save]);
  useEffect(() => {
    const app = AppState.addEventListener("change", (s) => s !== "active" && saveIndex());
    return () => {
      app.remove();
      saveIndex();
    };
  }, [saveIndex]);

  // a lone "+" is only half typed while the field is in use
  const bad = typedIndex(text) === undefined && !(editing && text.trim() === "+");
  const problem = bad ? "Not saved. Type it like 8.4, or +2.1 for a plus handicap. From +10.0 to 54.0." : null;
  useAnnounce(problem);

  const changeDrive = (by: number) => {
    const next = steppedDrive(drive, by);
    setDrive(next);
    AccessibilityInfo.announceForAccessibility(`${next} yards`);
    setSetting(db, "driveYd", next).catch(failed);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["bottom"]}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={styles.card}>
          <Text style={styles.heading}>Your GHIN index</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={(t) => {
              typed.current = t;
              setText(t);
            }}
            onFocus={() => setEditing(true)}
            onEndEditing={() => {
              setEditing(false);
              saveIndex();
            }}
            keyboardType="numbers-and-punctuation"
            returnKeyType="done"
            autoCorrect={false}
            maxLength={5}
            maxFontSizeMultiplier={1.4}
            accessibilityLabel="Your GHIN index"
          />
          {problem ? <Text style={styles.warn}>{problem}</Text> : null}
          <Text style={styles.note}>Used for strokes and net scores. A plus handicap is typed with its sign, like +2.1. Leave empty if you have none.</Text>
          {estimate === null ? null : (
            <Text style={styles.note}>
              App estimate from {used} rounds: {indexText(estimate)}, unofficial. Used for strokes while the field is empty.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.heading}>How far your drives go</Text>
          <View style={styles.stepper}>
            <Step label="Shorter by 5 yards" sign="−" disabled={atDriveEnd(drive, -5)} onPress={() => changeDrive(-5)} />
            <Text style={styles.drive} maxFontSizeMultiplier={1.4} accessibilityLabel={drive === null ? "Not set" : `${drive} yards`}>
              {drive ?? "–"} <Text style={styles.unit}>yd</Text>
            </Text>
            <Step label="Longer by 5 yards" sign="+" disabled={atDriveEnd(drive, 5)} onPress={() => changeDrive(5)} />
          </View>
          <Text style={styles.note}>Carry plus roll. Picks the suggested tee.</Text>
        </View>

        <Text style={styles.note}>Saved as you change them. Rounds already played keep the index they started with.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Step({ label, sign, disabled, onPress }: { label: string; sign: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.step, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Text style={styles.stepSign} allowFontScaling={false}>{sign}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  body: { padding: 16, gap: 14 },
  card: { gap: 8, padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  heading: { ...font.bold, fontSize: size.body, color: color.ink },
  input: { ...font.display, fontSize: size.heading, color: color.ink, alignSelf: "flex-start", minWidth: 112, minHeight: 48, paddingHorizontal: 12, borderRadius: radius.small, borderWidth: 1, borderColor: color.green },
  note: { ...font.regular, fontSize: size.label, color: color.muted },
  warn: { ...font.semibold, fontSize: size.label, color: color.watch },
  stepper: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  step: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: color.green, alignItems: "center", justifyContent: "center" },
  stepSign: { ...font.regular, fontSize: size.title, color: color.green },
  disabled: { opacity: 0.45 },
  drive: { ...font.display, fontSize: size.yardage, color: color.ink, fontVariant: ["tabular-nums"], flexShrink: 1 },
  unit: { ...font.regular, fontSize: size.body, color: color.muted },
});
