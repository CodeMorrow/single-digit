import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { SpaceGrotesk_700Bold } from "@expo-google-fonts/space-grotesk/700Bold";
import { SQLiteProvider } from "expo-sqlite";
import { migrate } from "@/data/db";
import { color, font, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

// Without this the splash hides while the layout still renders nothing.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [error, setError] = useState<Error | null>(null);
  // A font that fails to load falls back to the system font rather than blocking the app.
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_600SemiBold, Inter_700Bold, SpaceGrotesk_700Bold });
  useAnnounce(error ? "Your data couldn't be opened. Nothing was deleted." : null);
  // shortcut: no Export button yet; add it here when export exists.
  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hide();
  }, [fontsLoaded, fontError]);
  if (!fontsLoaded && !fontError) return null;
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
          headerTitleStyle: { ...font.display, color: color.ink },
          contentStyle: { backgroundColor: color.paper },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ title: "Bag and settings", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="club" options={{ title: "", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="search" options={{ title: "Find a course", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="course/[id]" options={{ title: "", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="course/[id]/tee-set" options={{ title: "New tee set", headerBackButtonDisplayMode: "minimal" }} />
        {/* Round mode is full screen; ✕ leaves it (design rules), so no swipe back into the course page */}
        <Stack.Screen name="round/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="round/[id]/map" options={{ headerShown: false }} />
        <Stack.Screen name="round/[id]/done" options={{ headerShown: false, presentation: "modal" }} />
        <Stack.Screen name="rounds" options={{ title: "Past rounds", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="scorecard/[id]" options={{ headerShown: false }} />
      </Stack>
    </SQLiteProvider>
  );
}

const styles = StyleSheet.create({
  error: { flex: 1, justifyContent: "center", padding: 24, gap: 12, backgroundColor: color.paper },
  title: { ...font.display, fontSize: size.heading, color: color.ink },
  body: { ...font.regular, color: color.ink },
  detail: { color: color.muted, ...font.regular, fontSize: size.label },
});
