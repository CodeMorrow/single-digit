import { useEffect, useState } from "react";
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, Stack, useLocalSearchParams, usePreventRemove } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { useCourse, useTeeSets } from "@/data/hooks";
import { deleteTeeSet, saveTeeSet, type TeeSet } from "@/data/teeSets";
import { indexProblem, teeEntry, type TeeForm, teeForm } from "@/golf/teeForm";
import { color, font, radius, size, teeColours } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

type Hole = { index: number; par?: number; strokeIndex?: number };

// Add a tee set, or fix the one named by `tee`.
export default function TeeSetScreen() {
  const { id, tee } = useLocalSearchParams<{ id: string; tee?: string }>();
  const course = useCourse(id);
  const tees = useTeeSets(id);
  const [deleting, setDeleting] = useState(false);
  const error = course.error ?? tees.error;
  useAnnounce(error && "This tee set couldn't be read. Nothing was deleted.");
  if (error) {
    return (
      <View style={styles.body}>
        <Text style={styles.note}>This tee set couldn&apos;t be read. Nothing was deleted. Go back and try again.</Text>
        <Text selectable style={styles.note}>{error.message}</Text>
      </View>
    );
  }
  if (course.data === undefined || !tees.data) return null;
  const saved = tees.data.find((t) => t.id === tee);
  if (course.data === null || (tee && !saved && !deleting)) return <Text style={[styles.note, styles.body]}>This isn&apos;t on the phone any more.</Text>;
  return <Form courseId={id} holes={course.data.features.holes} tees={tees.data} tee={saved} onDeleting={setDeleting} />;
}

// The fields start from what's saved or prefilled and are the source of truth while the screen is open.
function Form({ courseId, holes, tees, tee, onDeleting }: { courseId: string; holes: Hole[]; tees: TeeSet[]; tee?: TeeSet; onDeleting: (on: boolean) => void }) {
  const db = useSQLiteContext();
  const [initial] = useState(() => teeForm(holes, tees, tee));
  const [form, setForm] = useState(initial);
  const [nine, setNine] = useState(0);
  const [problem, setProblem] = useState<string>();
  const [state, setState] = useState<"editing" | "saving" | "leaving">("editing");
  useAnnounce(problem);
  const numbers = holes.map((h) => h.index);
  const net = indexProblem(form.indexes, numbers);
  useAnnounce(net?.bad.length ? net.text : undefined);

  usePreventRemove(state !== "leaving" && JSON.stringify(form) !== JSON.stringify(initial), ({ repeat }) =>
    Alert.alert("Leave without saving?", "What you typed here isn't saved yet.", [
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

  const change = (next: Partial<TeeForm>) => {
    setForm((f) => ({ ...f, ...next }));
    setProblem(undefined);
  };
  const changeHole = (key: "pars" | "indexes", i: number, value: string) => change({ [key]: form[key].map((v, j) => (j === i ? value : v)) });

  const save = async () => {
    const result = teeEntry(form, numbers);
    if ("problem" in result) {
      setProblem(result.problem);
      return;
    }
    setState("saving");
    try {
      await saveTeeSet(db, courseId, result.entry, tee?.id);
      setState("leaving");
    } catch (e) {
      setState("editing");
      setProblem(`That couldn't be saved. ${(e as Error).message}`);
    }
  };

  const remove = ({ id, name, yards }: TeeSet) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Delete the ${name} tees (${yards.toLocaleString("en-US")} yd)?`,
        message: "This removes the tee set from this course. Rounds you've already teed off don't change. This can't be undone.",
        options: ["Delete tee set", "Keep it"],
        cancelButtonIndex: 1,
      },
      async (i) => {
        if (i !== 0) return;
        setState("saving");
        // before the delete, so the screen doesn't flash "isn't on the phone" on the way out
        onDeleting(true);
        try {
          await deleteTeeSet(db, id);
          setState("leaving");
        } catch (e) {
          onDeleting(false);
          setState("editing");
          setProblem(`That couldn't be deleted. ${(e as Error).message}`);
        }
      },
    );

  const nines = Array.from({ length: Math.ceil(holes.length / 9) }, (_, n) => {
    const first = numbers[n * 9];
    const last = numbers[Math.min(n * 9 + 8, holes.length - 1)];
    return first === last ? `${first}` : `${first}–${last}`;
  });
  const prefilled = !tee && [...initial.pars, ...initial.indexes].some(Boolean);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: form.colour ? `${form.colour} tees` : "New tee set" }} />
      <ScrollView
        contentContainerStyle={styles.body}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Text style={styles.heading}>Tee color</Text>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Tee color">
          {teeColours.map(([name, hex]) => (
            <Pressable
              key={name}
              onPress={() => change({ colour: name })}
              style={[styles.chip, form.colour === name && styles.chipOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: form.colour === name }}
              accessibilityLabel={name}
            >
              <View style={[styles.swatch, { backgroundColor: hex }]} />
              <Text style={styles.chipText} maxFontSizeMultiplier={1.4}>{name}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.row}>
          <Field label="Rating" value={form.rating} placeholder="67.8" keyboard="decimal-pad" onChange={(rating) => change({ rating })} />
          <Field label="Slope" value={form.slope} placeholder="55–155" onChange={(slope) => change({ slope })} />
          <Field label="Total yards" value={form.yards} onChange={(yards) => change({ yards })} />
        </View>
        <Text style={styles.note}>All three are on the scorecard. Without rating and slope you still get yardages, but no net score.</Text>

        <Text style={styles.heading}>Par and stroke index</Text>
        {holes.length ? (
          <>
            {nines.length > 1 ? (
              <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Which holes">
                {nines.map((label, n) => (
                  <Pressable
                    key={label}
                    onPress={() => setNine(n)}
                    style={[styles.chip, nine === n && styles.tabOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: nine === n }}
                    accessibilityLabel={`Holes ${label}`}
                  >
                    <Text style={[styles.chipText, nine === n && styles.tabText]} maxFontSizeMultiplier={1.4}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.grid}>
              {numbers.slice(nine * 9, nine * 9 + 9).map((n, at) => {
                const i = nine * 9 + at;
                return (
                  <View key={i} style={[styles.cell, net?.bad.includes(i) && styles.cellBad]}>
                    <Text style={styles.cellTitle} maxFontSizeMultiplier={1.4}>Hole {n}</Text>
                    <View style={styles.row}>
                      <Slot label="Par" spoken={`Hole ${n} par`} value={form.pars[i]} onChange={(v) => changeHole("pars", i, v)} />
                      <Slot label="Index" spoken={`Hole ${n} stroke index`} value={form.indexes[i]} onChange={(v) => changeHole("indexes", i, v)} />
                    </View>
                  </View>
                );
              })}
            </View>
            {net ? (
              <Text style={net.bad.length ? styles.warn : styles.note}>{net.text}</Text>
            ) : null}
            <Text style={styles.note}>{prefilled ? "Filled in from the map or your last tee set here. Check them against the card." : "Check them against the card."}</Text>
          </>
        ) : (
          <Text style={styles.note}>This course has no mapped holes, so there&apos;s no par or index to type.</Text>
        )}
        {tee ? (
          <Pressable onPress={() => remove(tee)} disabled={state !== "editing"} style={styles.textButton} accessibilityRole="button">
            <Text style={styles.link}>Delete tee set</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={styles.footer}>
        {problem ? <Text style={styles.warn}>{problem}</Text> : null}
        <Pressable style={[styles.primary, state !== "editing" && styles.busy]} onPress={save} disabled={state !== "editing"} accessibilityRole="button">
          <Text style={styles.primaryText}>Save tee set</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

function Field({ label, value, placeholder, keyboard = "number-pad", onChange }: { label: string; value: string; placeholder?: string; keyboard?: "number-pad" | "decimal-pad"; onChange: (v: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.heading} maxFontSizeMultiplier={1.4}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color.muted}
        keyboardType={keyboard}
        maxLength={4}
        maxFontSizeMultiplier={1.4}
        accessibilityLabel={label}
      />
    </View>
  );
}

function Slot({ label, spoken, value, onChange }: { label: string; spoken: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.slotLabel} maxFontSizeMultiplier={1.4}>{label}</Text>
      <TextInput
        style={styles.slot}
        value={value}
        onChangeText={onChange}
        keyboardType="number-pad"
        maxLength={2}
        selectTextOnFocus
        maxFontSizeMultiplier={1.4}
        accessibilityLabel={spoken}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  body: { padding: 16, gap: 10 },
  heading: { ...font.bold, fontSize: size.body, color: color.ink },
  note: { ...font.regular, fontSize: size.label, color: color.muted },
  warn: { ...font.semibold, fontSize: size.label, color: color.flag },
  chips: { flexDirection: "row", gap: 6 },
  chip: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radius.small, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  chipOn: { borderWidth: 2, borderColor: color.green },
  chipText: { ...font.semibold, fontSize: size.body, color: color.ink },
  tabOn: { backgroundColor: color.green, borderColor: color.green },
  tabText: { color: color.onGreen },
  swatch: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: color.muted },
  row: { flexDirection: "row", gap: 8 },
  field: { flex: 1, gap: 4 },
  input: { ...font.display, fontSize: size.heading, color: color.ink, minHeight: 48, paddingHorizontal: 10, borderRadius: radius.small, borderWidth: 1, borderColor: color.green, backgroundColor: color.card },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { width: "31%", flexGrow: 1, maxWidth: "33%", padding: 8, gap: 2, borderRadius: radius.small, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  cellBad: { borderWidth: 2, borderColor: color.flag },
  cellTitle: { ...font.semibold, fontSize: size.label, color: color.ink },
  slotLabel: { ...font.regular, fontSize: size.label, color: color.muted, textAlign: "center" },
  slot: { ...font.display, fontSize: size.heading, color: color.ink, minHeight: 44, padding: 0, textAlign: "center", borderBottomWidth: 1, borderColor: color.muted },
  textButton: { minHeight: 44, justifyContent: "center" },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  footer: { paddingHorizontal: 20, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.paper },
  primary: { minHeight: 56, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  busy: { opacity: 0.6 },
});
