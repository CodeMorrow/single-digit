import { Pressable, StyleSheet, Text, View } from "react-native";
import { color, font, size } from "@/theme";

// A yardage between a shorter and a longer button, 5 yards a press.
export function Stepper({ value, atEnd, onStep }: { value: number | null; atEnd: (by: number) => boolean; onStep: (by: number) => void }) {
  const button = (by: number, label: string, sign: string) => {
    const disabled = atEnd(by);
    return (
      <Pressable
        onPress={() => onStep(by)}
        disabled={disabled}
        style={[styles.step, disabled && styles.disabled]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
      >
        <Text style={styles.sign} allowFontScaling={false}>{sign}</Text>
      </Pressable>
    );
  };
  return (
    <View style={styles.stepper}>
      {button(-5, "Shorter by 5 yards", "−")}
      <Text style={styles.value} maxFontSizeMultiplier={1.4} accessibilityLabel={value === null ? "Not set" : `${value} yards`}>
        {value ?? "–"} <Text style={styles.unit}>yd</Text>
      </Text>
      {button(5, "Longer by 5 yards", "+")}
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  step: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: color.green, alignItems: "center", justifyContent: "center" },
  sign: { ...font.regular, fontSize: size.title, color: color.green },
  disabled: { opacity: 0.45 },
  value: { ...font.display, fontSize: size.yardage, color: color.ink, fontVariant: ["tabular-nums"], flexShrink: 1 },
  unit: { ...font.regular, fontSize: size.body, color: color.muted },
});
