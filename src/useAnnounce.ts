import { useEffect } from "react";
import { AccessibilityInfo } from "react-native";

// VoiceOver reads text when it changes. accessibilityRole="alert" can't do this on iOS (React Native maps it to no trait).
export function useAnnounce(text: string | null | undefined): void {
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
