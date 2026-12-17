import { FlatList, Pressable, StyleSheet, Text } from "react-native";
import { Link } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSavedCourses } from "@/data/hooks";
import { color } from "@/theme";

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

// Play. Slice 1: search and saved courses; the "You're at" and resume cards come with the round (step 4).
export default function Play() {
  const { data: courses, error } = useSavedCourses();
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <Text style={styles.title}>Play</Text>
      <Link href="/search" asChild>
        <Pressable style={styles.search} accessibilityRole="search">
          <Text style={styles.searchText}>Search courses</Text>
        </Pressable>
      </Link>
      <Text style={styles.heading}>Saved on this phone</Text>
      {error && <Text style={styles.muted}>Saved courses couldn&apos;t be read: {error.message}</Text>}
      <FlatList
        data={courses ?? []}
        keyExtractor={(c) => c.id}
        ListEmptyComponent={
          courses && <Text style={styles.muted}>No courses yet. Search for one and save it, and it works without signal.</Text>
        }
        renderItem={({ item }) => (
          <Link href={{ pathname: "/course/[id]", params: { id: item.id } }} asChild>
            <Pressable style={styles.row}>
              <Text style={styles.rowName}>{item.name}</Text>
              <Text style={styles.muted}>Saved · {mb(item.bytes)} ›</Text>
            </Pressable>
          </Link>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper, paddingHorizontal: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "700", color: color.ink, marginTop: 8 },
  search: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  searchText: { fontSize: 15, color: color.muted },
  heading: { fontSize: 15, fontWeight: "700", color: color.ink },
  muted: { fontSize: 14, color: color.muted },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  rowName: { fontSize: 15, fontWeight: "600", color: color.ink, flexShrink: 1 },
});
