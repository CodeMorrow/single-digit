import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { useRound, useRoundHoles } from "@/data/hooks";
import { deleteRound } from "@/data/rounds";
import type { RoundHole } from "@/data/scores";
import { holePoints, holeStrokesText, netTotals, roundStrokes, roundStrokesText, strokeDots } from "@/golf/roundStrokes";
import { fairways, greens, parOf, putting, scoreMark, scoreName, toParText, totals } from "@/golf/score";
import { Chevron } from "@/Icons";
import { color, font, radius, size } from "@/theme";

// tables grow with Dynamic Type only this far, so four columns still fit
const CELL_MAX_SCALE = 1.4;

// The card of one round: totals, the holes by nines with marks, Fix a score and Delete round. Golfer data only, so it
// works after the course is removed from the phone.
export default function Scorecard() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  // back to where it was opened from: Past rounds, or Play after finishing a round
  const origin = from === "rounds" ? "Past rounds" : "Play";
  const leave = () => (from === "rounds" ? router.back() : router.dismissTo("/"));
  const db = useSQLiteContext();
  const { data: round, error: roundError } = useRound(id);
  const { data: card, error: cardError } = useRoundHoles(id);

  const error = roundError ?? cardError;
  if (error) return <Message text={`This scorecard couldn't be read. Nothing was deleted.\n\n${error.message}`} />;
  if (round === null) return <Message text="This round isn't on the phone any more." />;
  if (!round || !card) return null;

  const { total } = totals(card);
  const putts = putting(card);
  const gir = greens(card);
  const fir = fairways(card);
  const { handicap, strokes } = roundStrokes(round);
  const net = strokes && netTotals(card, strokes);
  const holesText = (n: number) => `${n} ${n === 1 ? "hole" : "holes"}`;
  const date = new Date(round.started_at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

  const confirmDelete = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: "Delete this round?",
        message: `${round.course_name}, ${date}${total.holes ? `, ${total.score}` : ""}. Its scores and GPS track are deleted from this phone. This can't be undone.`,
        options: ["Delete round", "Keep it"],
        cancelButtonIndex: 1,
      },
      (i) => {
        if (i !== 0) return;
        leave();
        deleteRound(db, round.id).catch((e: Error) =>
          Alert.alert("That couldn't be deleted", `The round or its GPS track may still be on the phone.\n\n${e.message}`),
        );
      },
    );

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable onPress={leave} style={styles.back} accessibilityRole="link" accessibilityLabel={`Back to ${origin}`}>
          <Chevron back color={color.green} />
          <Text style={styles.link}>{origin}</Text>
        </Pressable>
        <View style={styles.heading}>
          <Text style={styles.course} accessibilityRole="header">{round.course_name}</Text>
          <Text style={[styles.muted, styles.right]}>
            {[date, round.tee_set_name && `${round.tee_set_name} tees`, handicap !== null && roundStrokesText(handicap)]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.tiles}>
          <Tile value={total.holes ? String(total.score) : "–"} label={total.holes && total.holes < card.length ? `score · ${holesText(total.holes)}` : "score"} />
          {net?.holes ? (
            <>
              <Tile value={String(net.net)} label={net.holes < card.length ? `net · ${holesText(net.holes)}` : "net"} />
              <Tile value={String(net.points)} label={net.holes < card.length ? `Stableford · ${holesText(net.holes)}` : "Stableford"} />
            </>
          ) : null}
          {total.toPar !== null ? (
            <Tile value={toParText(total.toPar)} label={total.parHoles < total.holes ? `to par · ${holesText(total.parHoles)}` : "to par"} />
          ) : null}
          {putts.holes ? (
            <Tile value={String(putts.putts)} label={putts.holes < total.holes ? `putts · ${holesText(putts.holes)}` : "putts"} />
          ) : null}
          {gir.of ? <Tile value={`${gir.hit}/${gir.of}`} label="greens" /> : null}
          {fir.of ? <Tile value={`${fir.hit}/${fir.of}`} label="fairways" /> : null}
        </View>
        <Text style={styles.muted}>Circle = under par · square = over par (two for double, filled for triple or worse)
          {strokes?.some((n) => n > 0) ? " · dot = you got a stroke" : ""}
          {strokes?.some((n) => n < 0) ? " · + = you give one back" : ""}
        </Text>

        {card.length > 0 ? <Nine title="Front nine" foot="Out" holes={card.slice(0, 9)} first={1} strokes={strokes?.slice(0, 9)} /> : null}
        {card.length > 9 ? <Nine title="Back nine" foot="In" holes={card.slice(9, 18)} first={10} strokes={strokes?.slice(9)} /> : null}
        {card.length > 18 ? <Nine title="Extra holes" foot="Extra" holes={card.slice(18)} first={19} strokes={strokes && []} /> : null}

        <View style={styles.buttons}>
          {card.length > 0 ? (
            <Pressable
              onPress={() => router.push({ pathname: "/round/[id]/done", params: { id: round.id } })}
              style={styles.secondary}
              accessibilityRole="button"
            >
              <Text style={styles.link}>Fix a score</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={confirmDelete} style={styles.secondary} accessibilityRole="button">
            <Text style={styles.link}>Delete round</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.tileValue} maxFontSizeMultiplier={1.2}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

// `strokes` lines up with `holes`; with it the table gets dots and a Points column.
function Nine({ title, foot, holes, first, strokes }: { title: string; foot: string; holes: RoundHole[]; first: number; strokes?: number[] | null }) {
  const sum = totals(holes).total;
  const putts = putting(holes);
  const par = parOf(holes);
  const net = strokes && netTotals(holes, strokes);
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle} accessibilityRole="header">{title}</Text>
      <View style={styles.table}>
        <Row cells={["Hole", "Par", "Score", "Putts", ...(strokes ? ["Points"] : [])]} style={styles.headText} />
        {holes.map((h, i) => {
          const got = strokes?.[i];
          const points = holePoints(h, got);
          return (
            <Row
              key={first + i}
              cells={[
                got ? (
                  <Text style={styles.cellText} maxFontSizeMultiplier={CELL_MAX_SCALE}>
                    {first + i} <Text style={styles.dot}>{strokeDots(got)}</Text>
                  </Text>
                ) : (
                  first + i
                ),
                h.par ?? "–",
                h.score === null ? "" : <Score score={h.score} par={h.par} />,
                h.putts ?? "",
                ...(strokes ? [points ?? ""] : []),
              ]}
              label={[
                `Hole ${first + i}`,
                h.par === null ? "par unknown" : `par ${h.par}`,
                got ? holeStrokesText(got) : null,
                h.score === null ? "not scored" : `score ${h.score}`,
                h.score === null ? null : scoreName(h.score, h.par),
                h.putts === null ? null : `${h.putts} ${h.putts === 1 ? "putt" : "putts"}`,
                points === null ? null : `${points} ${points === 1 ? "point" : "points"}`,
              ]
                .filter(Boolean)
                .join(", ")}
            />
          );
        })}
        <Row
          cells={[foot, par ?? "–", sum.holes ? sum.score : "–", putts.holes ? putts.putts : "–", ...(net ? [net.holes ? net.points : "–"] : [])]}
          label={`${foot}, ${par === null ? "par unknown" : `par ${par}`}, ${sum.holes ? `score ${sum.score}` : "not scored"}${putts.holes ? `, ${putts.putts} putts` : ""}${net?.holes ? `, ${net.points} points` : ""}`}
          style={styles.footText}
        />
      </View>
      {sum.holes && (sum.holes < holes.length || putts.holes < sum.holes) ? (
        <Text style={styles.muted}>
          {foot}: score covers {sum.holes} of {holes.length} holes{putts.holes ? `, putts cover ${putts.holes}` : ""}
        </Text>
      ) : null}
    </View>
  );
}

// One accessible element per row, so VoiceOver reads a hole in one go.
function Row({ cells, label, style }: { cells: React.ReactNode[]; label?: string; style?: object }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={label ?? cells.join(", ")}>
      {cells.map((c, i) => (
        <View key={i} style={styles.cell}>
          {typeof c === "object" ? c : <Text style={[styles.cellText, style]} maxFontSizeMultiplier={CELL_MAX_SCALE}>{c}</Text>}
        </View>
      ))}
    </View>
  );
}

// Green circles under par, orange squares over; the shape carries the meaning (design rules › Scorecard marks).
function Score({ score, par }: { score: number; par: number | null }) {
  const mark = scoreMark(score, par);
  const tint = mark?.shape === "circle" ? color.green : color.flag;
  let node = (
    <Text
      style={[styles.cellText, styles.mark, mark && { color: mark.filled ? color.onGreen : tint }]}
      maxFontSizeMultiplier={CELL_MAX_SCALE}
    >
      {score}
    </Text>
  );
  if (!mark) return node;
  const corner = { borderRadius: mark.shape === "circle" ? 99 : 0 };
  if (mark.filled) return <View style={[corner, { backgroundColor: tint }]}>{node}</View>;
  // one ring per stroke under or over
  for (let i = 0; i < mark.count; i++) node = <View style={[styles.ring, corner, { borderColor: tint }]}>{node}</View>;
  return node;
}

function Message({ text }: { text: string }) {
  return (
    <SafeAreaView style={[styles.screen, styles.body]}>
      <Text style={styles.muted}>{text}</Text>
      <Pressable onPress={() => router.dismissTo("/")} style={styles.back} accessibilityRole="link">
        <Text style={styles.link}>Back to Play</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  heading: { flexShrink: 1, alignItems: "flex-end" },
  course: { ...font.display, fontSize: size.heading, color: color.ink, textAlign: "right" },
  body: { padding: 16, gap: 14 },
  muted: { ...font.regular, fontSize: size.label, color: color.muted },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", gap: 8, padding: 12, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  tile: { alignItems: "center", minWidth: 72 },
  tileValue: { ...font.display, fontSize: size.title, color: color.ink, fontVariant: ["tabular-nums"] },
  tileLabel: { ...font.regular, fontSize: size.label, color: color.muted },
  group: { gap: 8 },
  groupTitle: { ...font.bold, fontSize: size.body, color: color.ink },
  table: { overflow: "hidden", borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  row: { flexDirection: "row", alignItems: "center", minHeight: 36, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  cell: { flex: 1, alignItems: "center", paddingVertical: 4 },
  cellText: { ...font.regular, fontSize: size.body, color: color.ink, fontVariant: ["tabular-nums"] },
  headText: { ...font.semibold, fontSize: size.label, color: color.muted },
  footText: { ...font.bold },
  dot: { color: color.green },
  right: { textAlign: "right" },
  mark: { ...font.bold, minWidth: 24, lineHeight: 24, textAlign: "center" },
  ring: { borderWidth: 1.5, padding: 1.5 },
  buttons: { flexDirection: "row", gap: 8 },
  secondary: { flex: 1, minHeight: 48, padding: 8, borderRadius: radius.card, borderWidth: 1, borderColor: color.green, backgroundColor: color.card, alignItems: "center", justifyContent: "center" },
});
