import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { SQLiteProvider } from "expo-sqlite";
import { migrate } from "@/data/db";
import { color, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

export default function RootLayout() {
  const [error, setError] = useState<Error | null>(null);
  useAnnounce(error ? "Your data couldn't be opened. Nothing was deleted." : null);
  // shortcut: no Export button yet; add it here when export exists.
  if (error) {
    return (
      <View style={styles.error}>
        <Text style={styles.title}>Your data couldn&apos;t be opened</Text>
        <Text style={styles.body}>Nothing was deleted. Close the app and open it again; if this keeps happening, update the app.</Text>
        <Text selectable style={styles.detail}>
          {error.message}
        </Text>
      </View>
    );
  }
  return (
    <SQLiteProvider databaseName="single-digit.db" onInit={migrate} onError={setError}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: color.paper },
          headerShadowVisible: false,
          headerTintColor: color.green,
          headerTitleStyle: { color: color.ink },
          contentStyle: { backgroundColor: color.paper },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="search" options={{ title: "Find a course", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="course/[id]" options={{ title: "", headerBackButtonDisplayMode: "minimal" }} />
        {/* Round mode is full screen; ✕ leaves it (design rules), so no swipe back into the course page */}
        <Stack.Screen name="round/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="round/[id]/map" options={{ headerShown: false }} />
      </Stack>
    </SQLiteProvider>
  );
}

const styles = StyleSheet.create({
  error: { flex: 1, justifyContent: "center", padding: 24, gap: 12, backgroundColor: color.paper },
  title: { fontSize: size.heading, fontWeight: "600", color: color.ink },
  body: { color: color.ink },
  detail: { color: color.muted, fontSize: size.label },
});
