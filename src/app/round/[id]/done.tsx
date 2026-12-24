import { useState } from "react";
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { useCourse, useRound, useRoundHoles, useShots } from "@/data/hooks";
import { endRound, setHole } from "@/data/rounds";
import { type RoundHole, saveScore } from "@/data/scores";
import { roundStrokes } from "@/golf/roundStrokes";
import { type Fairway, scoreName } from "@/golf/score";
import { fixLog } from "@/round/fixLog";
import { afterSave, openingHole, savedFairway, saveStep } from "@/round/holeDone";
import { holeMarks, shotLines } from "@/round/mark";
import { useHole } from "@/round/useHole";
import { Chevron } from "@/Icons";
import { showScorecard } from "@/showScorecard";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const PUTTS = [0, 1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }));
const PENALTIES = [0, 1, 2, 3].map((n) => ({ value: n, label: String(n) }));
const FAIRWAY: { value: Fairway; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "hit", label: "Hit" },
  { value: "right", label: "Right" },
];

// Hole done: the score (needed), then putts, penalties and fairway folded away. Opened from Round and Map, and from the
// scorecard of a finished round as Fix a score, which needs no course on the phone.
export default function HoleDone() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: round, error: roundError } = useRound(id);
  const { data: course, error: courseError } = useCourse(round?.course_ref_id ?? "");
  const { data: card, error: cardError } = useRoundHoles(id);
  const { holes, holeNo: current } = useHole(round, course);
  // chosen once, so an auto hole change underneath can't swap the hole you're typing into, and finishing the round
  // from here doesn't turn this sheet into Fix a score while it closes
  const [opened, setOpened] = useState<{ hole: number; fix: boolean }>();

  const fix = opened ? opened.fix : round?.status === "done";
  const error = roundError ?? (fix ? undefined : courseError) ?? cardError;
  if (error) return <Gone text={`This hole couldn't be read. Nothing was deleted.\n\n${error.message}`} />;
  if (round === null || (round && !fix && course === null)) return <Gone text="This round isn't open any more." />;
  if (!round || !card || (!fix && !course)) return null;

  const numbers = fix ? card.map((_, i) => i + 1) : holes.map((h) => h.index);
  if (!opened) {
    setOpened({ hole: fix ? 1 : openingHole(id, current, (n) => card[n - 1]?.score != null), fix });
    return null;
  }
  const picked = opened.hole;
  const setPicked = (hole: number) => setOpened({ hole, fix });
  const pars: (number | null)[] = JSON.parse(round.pars ?? "[]");
  const pickHole = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title: "Score which hole?", options: [...numbers.map((n) => `Hole ${n}`), "Cancel"], cancelButtonIndex: numbers.length },
      (i) => i < numbers.length && setPicked(numbers[i]),
    );

  return (
    // keyed by hole, so each hole starts from what's saved for it
    <Form
      key={picked}
      roundId={id}
      hole={picked}
      par={pars[picked - 1] ?? null}
      strokes={roundStrokes(round).strokes?.[picked - 1]}
      saved={card[picked - 1]}
      current={current}
      next={fix ? undefined : afterSave(numbers, picked, current)}
      onPickHole={pickHole}
      fixHoles={fix ? numbers : undefined}
      onPick={setPicked}
    />
  );
}

function Form({
  roundId,
  hole,
  par,
  strokes,
  saved,
  current,
  next,
  onPickHole,
  fixHoles,
  onPick,
}: {
  roundId: string;
  hole: number;
  par: number | null;
  /** Strokes received here; undefined when the round has none. */
  strokes: number | undefined;
  saved: RoundHole | undefined;
  current: number;
  next: number | undefined;
  onPickHole: () => void;
  /** Set when fixing a finished round: the holes to pick from. */
  fixHoles: number[] | undefined;
  onPick: (hole: number) => void;
}) {
  const db = useSQLiteContext();
  const [score, setScore] = useState(saved?.score ?? par ?? 4);
  const [putts, setPutts] = useState(saved?.putts ?? null);
  const [penalties, setPenalties] = useState(saved?.penalties ?? null);
  const [fairway, setFairway] = useState(saved?.fairway ?? null);
  const [open, setOpen] = useState(!!fixHoles || putts !== null || penalties !== null || fairway !== null);
  const [busy, setBusy] = useState(false);
  const name = scoreName(score, par);
  const tooMany = (putts ?? 0) + (penalties ?? 0) > score ? "Putts and penalties add up to more than the score." : null;
  const net = strokes === undefined ? null : `net ${score - strokes}`;
  useAnnounce(`Hole ${hole}, ${[score, name, net].filter(Boolean).join(", ")}`);
  useAnnounce(tooMany);
  const extras = par === 3 ? "Add putts and penalties (optional)" : "Add putts, penalties, fairway (optional)";

  const save = async () => {
    setBusy(true);
    try {
      await saveScore(db, roundId, hole, { score, putts, penalties, fairway: savedFairway(par, fairway) });
      const step = saveStep(!!fixHoles, current, next);
      if (step === "finish") {
        await endRound(db, roundId);
        return showScorecard(roundId);
      }
      if (step !== "back") {
        // the field-test record; a failed line mustn't block the score
        fixLog(roundId)({ kind: "hole", from: current, to: step.to, by: "hand", t: Date.now() }).catch(() => {});
        await setHole(db, roundId, step.to);
      }
      router.back();
    } catch (e) {
      setBusy(false);
      Alert.alert("That couldn't be saved", `Try again. If it keeps failing, close the app and open it again.\n\n${(e as Error).message}`);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={["bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} disabled={busy} style={styles.back} accessibilityRole="button" accessibilityLabel={fixHoles ? "Back to scorecard" : `Back to hole ${current}`}>
          <Chevron back color={color.green} />
          <Text style={styles.link}>{fixHoles ? "Scorecard" : `Hole ${current}`}</Text>
        </Pressable>
        <Text style={styles.sub}>Only the score is needed</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {fixHoles ? (
          <View style={styles.group}>
            <Text style={styles.title} accessibilityRole="header">Fix a score</Text>
            <Text style={styles.groupTitle}>Pick the hole</Text>
            <View style={styles.grid}>
              {fixHoles.map((n) => (
                <Pressable
                  key={n}
                  onPress={() => onPick(n)}
                  disabled={busy}
                  style={[styles.gridHole, n === hole && styles.chipOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: n === hole }}
                  accessibilityLabel={`Hole ${n}`}
                >
                  <Text style={[styles.chipText, n === hole && styles.chipTextOn]} maxFontSizeMultiplier={1.4}>{n}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        <View style={styles.titleRow}>
          <Text style={styles.title} accessibilityRole="header">
            Hole {hole}
            {par !== null ? ` · Par ${par}` : ""}
          </Text>
          {fixHoles ? null : (
            <Pressable onPress={onPickHole} style={styles.textButton} accessibilityRole="button">
              <Text style={styles.link}>Change hole</Text>
            </Pressable>
          )}
        </View>

        {fixHoles && saved?.score == null ? <Text style={styles.sub}>Not scored yet. Save change adds this score.</Text> : null}

        <View style={styles.scoreCard}>
          <Step label="One less" sign="−" disabled={score <= 1} onPress={() => setScore(score - 1)} />
          <View style={styles.scoreBlock} accessible accessibilityLabel={[`Score ${score}`, name, net].filter(Boolean).join(", ")}>
            <Text style={styles.score} maxFontSizeMultiplier={1.2}>{score}</Text>
            {name || net ? <Text style={styles.sub}>{[name, net].filter(Boolean).join(" · ")}</Text> : null}
          </View>
          <Step label="One more" sign="+" disabled={score >= 99} onPress={() => setScore(score + 1)} />
        </View>

        {open ? (
          <>
            <Chips title="Putts" options={PUTTS} value={putts} onPick={setPutts} />
            <Chips title="Penalties" options={PENALTIES} value={penalties} onPick={setPenalties} />
            {par !== 3 ? <Chips title="Fairway" options={FAIRWAY} value={fairway} onPick={setFairway} /> : null}
          </>
        ) : (
          <Pressable onPress={() => setOpen(true)} style={styles.secondary} accessibilityRole="button">
            <Text style={styles.link}>{extras}</Text>
          </Pressable>
        )}

        <MarkedShots roundId={roundId} hole={hole} />
      </ScrollView>

      <View style={styles.footer}>
        {tooMany ? <Text style={styles.warn}>{tooMany}</Text> : null}
        {next === undefined && !fixHoles ? <Text style={styles.sub}>Last hole. Saving ends the round.</Text> : null}
        <Pressable
          onPress={save}
          disabled={busy || !!tooMany}
          style={[styles.primary, !!tooMany && styles.disabled]}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || !!tooMany }}
        >
          <Text style={styles.primaryText}>{fixHoles ? "Save change" : next === undefined ? "Save and finish round" : `Save, go to ${next}`}</Text>
        </Pressable>
      </View>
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

// What was marked on this hole; nothing when nothing was.
function MarkedShots({ roundId, hole }: { roundId: string; hole: number }) {
  const { data: shots, error } = useShots();
  if (error) return <Text style={styles.sub}>Your marked shots couldn&apos;t be read. Nothing was deleted.</Text>;
  const lines = shotLines(holeMarks(shots ?? [], roundId, hole));
  if (!lines.length) return null;
  return (
    <View>
      <Text style={styles.groupTitle} accessibilityRole="header">Marked shots</Text>
      {lines.map((line, i) => (
        <View
          key={line.id}
          style={[styles.shot, i > 0 && styles.shotRule]}
          accessible
          accessibilityLabel={[line.club, line.yd !== null && `${line.yd} yards`, line.where].filter(Boolean).join(", ")}
        >
          <Text style={styles.shotClub}>{line.club}</Text>
          <Text style={styles.shotWhere}>
            {line.yd !== null ? <Text style={styles.shotYd}>{line.yd} yd · </Text> : null}
            {line.where}
          </Text>
        </View>
      ))}
    </View>
  );
}

// One choice; tapping the picked one unpicks it.
function Chips<T extends number | string>({
  title,
  options,
  value,
  onPick,
}: {
  title: string;
  options: { value: T; label: string }[];
  value: T | null;
  onPick: (v: T | null) => void;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.chips}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onPick(on ? null : o.value)}
              style={[styles.chip, on && styles.chipOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${title} ${o.label}`}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Gone({ text }: { text: string }) {
  return (
    <SafeAreaView style={[styles.screen, styles.body]}>
      <Text style={styles.sub}>{text}</Text>
      <Pressable onPress={() => router.dismissTo("/")} style={styles.textButton} accessibilityRole="link">
        <Text style={styles.link}>Back to Play</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  body: { padding: 16, gap: 18 },
  titleRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  title: { ...font.display, fontSize: size.title, color: color.ink },
  sub: { ...font.regular, fontSize: size.body, color: color.muted, textAlign: "center", flexShrink: 1 },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  textButton: { minHeight: 44, justifyContent: "center" },
  scoreCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderRadius: radius.hero,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  scoreBlock: { alignItems: "center", flexShrink: 1 },
  score: { ...font.display, fontSize: 72, color: color.ink, fontVariant: ["tabular-nums"] },
  step: { width: 64, height: 64, borderRadius: 32, borderWidth: 1, borderColor: color.green, alignItems: "center", justifyContent: "center" },
  stepSign: { ...font.regular, fontSize: 32, color: color.green },
  disabled: { opacity: 0.45 },
  secondary: { minHeight: 52, padding: 8, borderRadius: radius.card, borderWidth: 1, borderColor: color.green, alignItems: "center", justifyContent: "center" },
  shot: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, paddingVertical: 8 },
  shotRule: { borderTopWidth: 1, borderTopColor: color.line },
  shotClub: { ...font.regular, fontSize: size.body, color: color.ink },
  shotWhere: { ...font.regular, fontSize: size.body, color: color.muted },
  shotYd: { ...font.bold, color: color.ink },
  group: { gap: 8 },
  groupTitle: { ...font.bold, fontSize: size.body, color: color.ink },
  chips: { flexDirection: "row", gap: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  gridHole: { width: "15%", minHeight: 48, borderRadius: radius.small, borderWidth: 1, borderColor: color.green, backgroundColor: color.card, alignItems: "center", justifyContent: "center" },
  chip: { flex: 1, minHeight: 48, borderRadius: radius.small, borderWidth: 1, borderColor: color.green, backgroundColor: color.card, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: color.green },
  chipText: { ...font.semibold, fontSize: size.button, color: color.green },
  chipTextOn: { color: color.onGreen },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: color.line },
  warn: { ...font.semibold, fontSize: size.body, color: color.watch, textAlign: "center" },
  primary: { minHeight: 56, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
});
