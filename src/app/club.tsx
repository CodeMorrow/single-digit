import { useEffect, useState } from "react";
import { AccessibilityInfo, ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, Stack, useLocalSearchParams, usePreventRemove } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { removeClub, saveClub } from "@/data/clubs";
import { useClubs } from "@/data/hooks";
import { type Club, type ClubType, partialYd } from "@/golf/clubs";
import { Stepper } from "@/Stepper";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const TYPES: [ClubType, string][] = [["wood", "Wood"], ["hybrid", "Hybrid"], ["iron", "Iron"], ["wedge", "Wedge"], ["putter", "Putter"]];
// where the yards start before they're touched. shortcut: a putter has no distance but the table needs one, so it's 1
const DEFAULT_YD: Record<ClubType, number> = { wood: 215, hybrid: 195, iron: 150, wedge: 90, putter: 1 };
const PARTIALS = ["chest", "waist", "knee"] as const;

// Add a club, or edit the one named by `id`.
export default function ClubScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, error } = useClubs();
  // the bag as it was on opening, so removing the club doesn't pull the form out from under its own way back
  const [clubs, setClubs] = useState<Club[]>();
  if (!clubs && data) setClubs(data);
  useAnnounce(error && "Your clubs couldn't be read. Nothing was deleted.");
  if (error) {
    return (
      <View style={styles.body}>
        <Text style={styles.note}>Your clubs couldn&apos;t be read. Nothing was deleted. Go back and try again.</Text>
        <Text selectable style={styles.note}>{error.message}</Text>
      </View>
    );
  }
  if (!clubs) return null;
  const club = clubs.find((c) => c.id === id);
  if (id && !club) return <Text style={[styles.note, styles.body]}>This club isn&apos;t in your bag any more.</Text>;
  return <Form club={club} count={clubs.length} />;
}

function Form({ club, count }: { club?: Club; count: number }) {
  const db = useSQLiteContext();
  const [initial] = useState(() => ({
    type: club?.type ?? ("iron" as ClubType),
    name: club?.name ?? "",
    carry: club && club.type !== "putter" ? club.carryYd : null,
    chest: String(club?.chestYd ?? ""),
    waist: String(club?.waistYd ?? ""),
    knee: String(club?.kneeYd ?? ""),
  }));
  const [form, setForm] = useState(initial);
  const [problem, setProblem] = useState<string>();
  const [state, setState] = useState<"editing" | "saving" | "leaving">("editing");
  useAnnounce(problem);

  usePreventRemove(state !== "leaving" && JSON.stringify(form) !== JSON.stringify(initial), ({ repeat }) =>
    Alert.alert("Leave without saving?", "What you changed here isn't saved yet.", [
      { text: "Keep editing", style: "cancel" },
      {
        text: "Leave",
        style: "destructive",
        onPress: () => {
          setForm(initial);
          repeat();
        },
      },
    ]),
  );
  // after the guard above has seen "leaving"
  useEffect(() => {
    if (state === "leaving") router.back();
  }, [state]);

  const change = (next: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...next }));
    setProblem(undefined);
  };
  const wedge = form.type === "wedge";
  const carry = form.type === "putter" ? DEFAULT_YD.putter : (form.carry ?? DEFAULT_YD[form.type]);
  const stepped = (by: number) => Math.min(450, Math.max(5, carry + by));

  const write = async (action: () => Promise<unknown>, failed: string) => {
    setState("saving");
    try {
      await action();
      setState("leaving");
    } catch (e) {
      setState("editing");
      setProblem(`${failed} ${(e as Error).message}`);
    }
  };

  const save = () => {
    const [chestYd, waistYd, kneeYd] = PARTIALS.map((p) => (wedge ? partialYd(form[p]) : null));
    if (!form.name.trim()) return setProblem("Type the name on the club.");
    if (chestYd === undefined || waistYd === undefined || kneeYd === undefined) return setProblem("A partial swing is 1 to 450 yards, or empty.");
    write(() => saveClub(db, { type: form.type, name: form.name, carryYd: carry, chestYd, waistYd, kneeYd }, club?.id), "That couldn't be saved.");
  };

  const remove = (gone: Club) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Remove the ${gone.name}?`,
        message: "It leaves your bag and the club suggestions. Rounds hit with it stay in your history. Add it back any time.",
        options: ["Remove club", "Keep it"],
        cancelButtonIndex: 1,
      },
      (i) => {
        if (i === 0) write(() => removeClub(db, gone.id), "That couldn't be removed.");
      },
    );

  const busy = state !== "editing";
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: club ? club.name : "Add a club" }} />
      <ScrollView contentContainerStyle={styles.body} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text style={styles.heading}>Type</Text>
        <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Club type">
          {TYPES.map(([type, label]) => (
            <Pressable
              key={type}
              onPress={() => change({ type })}
              style={[styles.chip, form.type === type && styles.chipOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: form.type === type }}
              accessibilityLabel={label}
            >
              <Text style={[styles.chipText, form.type === type && styles.chipTextOn]} maxFontSizeMultiplier={1.2} numberOfLines={1}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.heading}>Name on the club</Text>
        <TextInput
          style={styles.input}
          value={form.name}
          onChangeText={(name) => change({ name })}
          autoCorrect={false}
          returnKeyType="done"
          maxLength={12}
          maxFontSizeMultiplier={1.4}
          accessibilityLabel="Name on the club"
        />

        {form.type === "putter" ? null : (
          <View style={styles.card}>
            <Text style={styles.heading}>Full-swing yards</Text>
            <Stepper
              value={carry}
              atEnd={(by) => stepped(by) === carry}
              onStep={(by) => {
                change({ carry: stepped(by) });
                AccessibilityInfo.announceForAccessibility(`${stepped(by)} yards`);
              }}
            />
            <Text style={styles.note}>Your best guess, roll included. Marked shots will correct it.</Text>
          </View>
        )}

        {wedge ? (
          <>
            <Text style={styles.heading}>Partial swings (optional)</Text>
            <View style={styles.row}>
              {PARTIALS.map((p) => {
                const label = p[0].toUpperCase() + p.slice(1);
                return (
                  <View key={p} style={styles.field}>
                    <Text style={styles.note} maxFontSizeMultiplier={1.4}>{label}</Text>
                    <TextInput
                      style={styles.input}
                      value={form[p]}
                      onChangeText={(v) => change({ [p]: v })}
                      keyboardType="number-pad"
                      maxLength={3}
                      maxFontSizeMultiplier={1.4}
                      accessibilityLabel={`${label} swing yards`}
                    />
                  </View>
                );
              })}
            </View>
            <Text style={styles.note}>The yardage screen suggests these inside 100 yards.</Text>
          </>
        ) : null}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={styles.footer}>
        {problem ? <Text style={styles.warn}>{problem}</Text> : null}
        {club ? (
          <Pressable style={[styles.secondary, busy && styles.busy]} onPress={() => remove(club)} disabled={busy} accessibilityRole="button">
            <Text style={styles.secondaryText}>Remove from bag</Text>
          </Pressable>
        ) : (
          <Text style={[styles.note, styles.center]}>
            {count < 14 ? `${count + 1} of 14 clubs after this one.` : `${count + 1} clubs after this one. A round allows 14.`}
          </Text>
        )}
        <Pressable style={[styles.primary, busy && styles.busy]} onPress={save} disabled={busy} accessibilityRole="button">
          <Text style={styles.primaryText}>{club ? "Save changes" : "Save club"}</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  body: { padding: 16, gap: 10 },
  heading: { ...font.bold, fontSize: size.body, color: color.ink },
  note: { ...font.regular, fontSize: size.label, color: color.muted },
  warn: { ...font.semibold, fontSize: size.label, color: color.flag },
  center: { textAlign: "center" },
  row: { flexDirection: "row", gap: 6 },
  chip: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.small, borderWidth: 1, borderColor: color.green, backgroundColor: color.card },
  chipOn: { backgroundColor: color.green },
  chipText: { ...font.semibold, fontSize: size.label, color: color.green },
  chipTextOn: { color: color.onGreen },
  input: { ...font.display, fontSize: size.heading, color: color.ink, minHeight: 48, paddingHorizontal: 12, borderRadius: radius.small, borderWidth: 1, borderColor: color.green, backgroundColor: color.card },
  card: { gap: 8, padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  field: { flex: 1, gap: 4 },
  footer: { paddingHorizontal: 20, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.paper },
  secondary: { minHeight: 48, borderRadius: radius.small, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: color.green, backgroundColor: color.card },
  secondaryText: { ...font.semibold, fontSize: size.body, color: color.green },
  primary: { minHeight: 56, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  busy: { opacity: 0.6 },
});
