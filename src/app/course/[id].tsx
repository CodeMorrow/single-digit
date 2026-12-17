import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useCourse } from "@/data/hooks";
import { color } from "@/theme";

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

// Course. Slice 1 step 3: what was saved. Tee off arrives in step 4, Remove with it (blocked while a round plays).
export default function Course() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: course, error } = useCourse(id);
  if (error) return <Text style={[styles.body, styles.pad]}>This course couldn&apos;t be read: {error.message}</Text>;
  if (course === undefined) return null;
  if (course === null) return <Text style={[styles.body, styles.pad]}>This course isn&apos;t on the phone any more.</Text>;

  const { holes, greens } = course.features;
  const mapped = holes.filter((h) => h.greenId).length;
  const coverage =
    holes.length > 0
      ? `${holes.length} holes mapped${mapped < holes.length ? ` · ${holes.length - mapped} without a green` : ""}`
      : greens.length > 0
        ? "Greens only: no hole lines mapped yet"
        : "Not mapped: no holes or greens in OpenStreetMap";

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.title}>{course.name}</Text>
      <View style={styles.card}>
        <Text style={styles.body}>{coverage}</Text>
        <Text style={styles.muted}>Saved · {mb(course.bytes)} · works without signal</Text>
      </View>
      <Text style={styles.attribution}>Course data © OpenStreetMap contributors</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "700", color: color.ink },
  card: { backgroundColor: color.card, borderColor: color.line, borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  body: { fontSize: 15, color: color.ink },
  muted: { fontSize: 14, color: color.muted },
  attribution: { fontSize: 11, color: color.muted },
});
