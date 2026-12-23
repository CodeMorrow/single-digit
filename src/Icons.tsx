import { View } from "react-native";

// Drawn 2 pt strokes, so no icon font or SVG library. Decorative: the button or row around it carries the label.
export function Chevron({ back, color }: { back?: boolean; color: string }) {
  return (
    <View
      style={{ width: 10, height: 10, borderTopWidth: 2, borderRightWidth: 2, borderColor: color, transform: [{ rotate: back ? "-135deg" : "45deg" }] }}
    />
  );
}

export function Close({ color }: { color: string }) {
  const bar = { position: "absolute", width: 20, height: 2, backgroundColor: color } as const;
  return (
    <View style={{ width: 20, height: 20, alignItems: "center", justifyContent: "center" }}>
      <View style={[bar, { transform: [{ rotate: "45deg" }] }]} />
      <View style={[bar, { transform: [{ rotate: "-45deg" }] }]} />
    </View>
  );
}
