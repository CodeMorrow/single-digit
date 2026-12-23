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

// two sliders, for the settings pill
export function Sliders({ color }: { color: string }) {
  const knob = { position: "absolute", width: 7, height: 7, borderRadius: 4, borderWidth: 2, borderColor: color } as const;
  const bar = { position: "absolute", height: 2, backgroundColor: color } as const;
  return (
    <View style={{ width: 18, height: 16 }}>
      <View style={[bar, { top: 3, left: 0, width: 9 }]} />
      <View style={[knob, { top: 0, left: 9 }]} />
      <View style={[bar, { top: 3, left: 16, width: 2 }]} />
      <View style={[bar, { top: 11, left: 0, width: 2 }]} />
      <View style={[knob, { top: 8, left: 2 }]} />
      <View style={[bar, { top: 11, left: 9, width: 9 }]} />
    </View>
  );
}
