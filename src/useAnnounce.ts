import { useEffect } from "react";
import { AccessibilityInfo } from "react-native";

// VoiceOver reads text when it changes. accessibilityRole="alert" can't do this on iOS (React Native maps it to no trait).
// `key`: say it again only when this changes (e.g. the text without its live numbers); defaults to the text.
export function useAnnounce(text: string | null | undefined, key: string | null | undefined = text): void {
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for text on purpose
  }, [key]);
}
