import { StyleSheet, Text, View } from "react-native";
import { scoreMark } from "@/golf/score";
import { color, font, size } from "@/theme";

// Green circles under par, orange squares over; the shape carries the meaning (design rules › Scorecard marks).
export function ScoreMark({ score, par, maxScale }: { score: number; par: number | null; maxScale: number }) {
  const mark = scoreMark(score, par);
  const tint = mark?.shape === "circle" ? color.green : color.flag;
  let node = (
    <Text style={[styles.text, mark && { color: mark.filled ? color.onGreen : tint }]} maxFontSizeMultiplier={maxScale}>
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

const styles = StyleSheet.create({
  text: { ...font.bold, fontSize: size.body, color: color.ink, fontVariant: ["tabular-nums"], minWidth: 24, lineHeight: 24, textAlign: "center" },
  ring: { borderWidth: 1.5, padding: 1.5 },
});
