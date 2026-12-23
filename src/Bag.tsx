import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Link } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";
import { addStartingBag } from "@/data/clubs";
import { useClubs, useShots } from "@/data/hooks";
import { clubNumber, SHOTS_TO_MEASURE } from "@/golf/clubs";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

// The clubs on the Bag and settings screen. `driveYd` is what the starting bag is worked out from.
export function Bag({ driveYd }: { driveYd: number | null }) {
  const db = useSQLiteContext();
  const { data: clubs, error } = useClubs();
  const { data: shots, error: shotsError } = useShots();
  const [picked, setPicked] = useState<string>();
  const [making, setMaking] = useState(false);
  useAnnounce(error && "Your clubs couldn't be read. Nothing was deleted.");
  if (error) return <Text style={styles.note}>Your clubs couldn&apos;t be read. Nothing was deleted. Close the app and open it again.</Text>;
  // waits for the shots, so a typed number never flashes up as the club's
  if (!clubs || (!shots && !shotsError)) return null;
  const club = clubs.find((c) => c.id === picked) ?? clubs[0];
  const number = club && clubNumber(club, shots ?? []);
  const partials = club
    ? ([["chest", club.chestYd], ["waist", club.waistYd], ["knee", club.kneeYd]] as const).filter(([, yd]) => yd !== null)
    : [];

  // one at a time: a second call while the first is writing can fail on a locked database
  const makeBag = async (drive: number) => {
    setMaking(true);
    try {
      await addStartingBag(db, drive);
    } catch (e) {
      Alert.alert("That couldn't be saved", `Try again. If it keeps failing, close the app and open it again.\n\n${(e as Error).message}`);
    } finally {
      setMaking(false);
    }
  };

  const add = (style: object, textStyle: object) => (
    <Link href="/club" asChild>
      <Pressable style={style} accessibilityRole="button">
        <Text style={textStyle}>Add club</Text>
      </Pressable>
    </Link>
  );

  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">Clubs · yards</Text>
      {!club ? (
        <View style={styles.card}>
          <Text style={styles.heading}>No clubs yet</Text>
          <Text style={styles.note}>
            {driveYd === null
              ? "Set how far your drives go to start with 11 clubs, or add your own."
              : `Start with 11 clubs worked out from your drive of ${driveYd} yd, or add your own.`}
          </Text>
          <Pressable
            style={[styles.primary, (driveYd === null || making) && styles.disabled]}
            disabled={driveYd === null || making}
            onPress={() => driveYd !== null && makeBag(driveYd)}
            accessibilityRole="button"
            accessibilityState={{ disabled: driveYd === null || making }}
          >
            <Text style={styles.primaryText}>Make my starting bag</Text>
          </Pressable>
          {add(styles.outline, styles.link)}
        </View>
      ) : (
        <>
          <View style={styles.grid}>
            {clubs.map((c) => {
              const { yd } = clubNumber(c, shots ?? []);
              return (
                <Pressable
                  key={c.id}
                  style={[styles.tile, c.id === club.id && styles.tileOn]}
                  onPress={() => setPicked(c.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: c.id === club.id }}
                  accessibilityLabel={c.type === "putter" ? c.name : `${c.name}, ${yd} yards`}
                >
                  <Text style={styles.note} numberOfLines={1} maxFontSizeMultiplier={1.4}>{c.name}</Text>
                  <Text style={styles.yards} maxFontSizeMultiplier={1.4}>{c.type === "putter" ? "–" : yd}</Text>
                </Pressable>
              );
            })}
            {add(styles.addTile, styles.link)}
          </View>
          <View style={[styles.card, styles.selected]}>
            <View style={styles.row}>
              <Text style={[styles.heading, styles.shrink]}>{club.type === "putter" ? club.name : `${club.name} · ${number.yd} yd`}</Text>
              <Link href={{ pathname: "/club", params: { id: club.id } }} asChild>
                <Pressable style={styles.edit} accessibilityRole="button" accessibilityLabel={`Edit ${club.name}`}>
                  <Text style={styles.link}>Edit</Text>
                </Pressable>
              </Link>
            </View>
            {club.type === "putter" ? null : shotsError ? (
              <Text style={styles.note}>Your shots couldn&apos;t be read, so these are the numbers you typed.</Text>
            ) : number.mostLand ? (
              <Text style={styles.note}>
                Most land {number.mostLand[0]}–{number.mostLand[1]} · {number.shots} shots, {number.trust} trust
              </Text>
            ) : (
              <Text style={styles.note}>
                Your number until {SHOTS_TO_MEASURE} shots ({number.shots} so far) · {number.trust}
              </Text>
            )}
            {partials.length ? <Text style={styles.note}>Partial swings: {partials.map(([name, yd]) => `${name} ${yd}`).join(" · ")}</Text> : null}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  heading: { ...font.bold, fontSize: size.body, color: color.ink },
  note: { ...font.regular, fontSize: size.label, color: color.muted },
  card: { gap: 10, padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  selected: { paddingVertical: 10, gap: 4, borderWidth: 2, borderColor: color.green },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  shrink: { flexShrink: 1 },
  edit: { minHeight: 44, minWidth: 44, alignItems: "flex-end", justifyContent: "center" },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tile: { width: "32%", minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.small, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  tileOn: { borderWidth: 2, borderColor: color.green },
  addTile: { width: "32%", minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.small, borderWidth: 1, borderStyle: "dashed", borderColor: color.green },
  yards: { ...font.display, fontSize: size.heading, color: color.ink, fontVariant: ["tabular-nums"] },
  primary: { minHeight: 48, borderRadius: radius.small, alignItems: "center", justifyContent: "center", backgroundColor: color.green },
  primaryText: { ...font.bold, fontSize: size.body, color: color.onGreen },
  outline: { minHeight: 48, borderRadius: radius.small, alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: color.green },
  disabled: { opacity: 0.45 },
});
