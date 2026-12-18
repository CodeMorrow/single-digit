import { useEffect, useMemo, useRef, useState } from "react";
import { ActionSheetIOS, Alert, Linking, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { useCourse, useRound } from "@/data/hooks";
import { deleteRound, endRound, setHole, setPin } from "@/data/rounds";
import { nextHoleAt } from "@/geo/geo";
import { fixLog, fixLogFile } from "@/round/fixLog";
import { useFix } from "@/round/useFix";
import { type FcbPin, type Fix, type Pin, canAutoChange, hazardLabel, hazardText, hazardsInPlay, heightsFt, holeGreen, isTap, playsLikeShown, roundYards } from "@/round/yards";
import { color } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const PINS: { pin: FcbPin; label: string }[] = [
  { pin: "front", label: "FRONT" },
  { pin: "center", label: "CENTER" },
  { pin: "back", label: "BACK" },
];

// Round: hole header with arrows and picker, live front/center/back (tap one to set the pin), ✕ asks first.
export default function Round() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const { data: round, error: roundError } = useRound(id);
  const { data: course, error: courseError } = useCourse(round?.course_ref_id ?? "");
  const gps = useFix();
  const [logError, setLogError] = useState<string>();
  const log = useMemo(() => fixLog(id), [id]);

  const holes = course?.features.holes ?? [];
  // falls back to the first hole if the stored one isn't in the list (e.g. the course was saved again)
  const hole = holes.find((h) => h.index === round?.current_hole) ?? holes[0];
  const holeNo = hole?.index ?? round?.current_hole ?? 1;
  const tap = course?.taps.find((t) => t.hole === holeNo)?.at;
  const green = course ? holeGreen(hole?.greenId, course.features.greens, tap) : undefined;
  const pins: Record<string, Pin> = round ? JSON.parse(round.pins) : {};
  // par from the tee-off snapshot (round.pars, in play order), not the course as saved now
  const par = hole && round?.pars ? (JSON.parse(round.pars) as (number | null)[])[holes.indexOf(hole)] : undefined;
  const pin = pins[holeNo] ?? "center";
  const yards = course
    ? roundYards({
        fix: gps.fix,
        now: gps.now,
        precise: gps.precise,
        outline: course.outline,
        green,
        pin,
      })
    : null;

  // the one with the nearest reach (water first on a tie); none on the green. Worked out per fix, not per 1 s tick.
  const inPlay = yards?.kind === "yards" && !yards.onGreen;
  const pinKey = JSON.stringify(pin);
  const hazard = useMemo(
    () => (inPlay && course && green && gps.fix ? hazardsInPlay(gps.fix.at, green, pin, course.features)[0] : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pin is re-parsed each render; pinKey stands for it
    [inPlay, course, green, gps.fix, pinKey],
  );
  // heights at you and the pin for the fix log, and the plays-like card from them
  const grid = hole && course?.heights.get(hole.id);
  const heights = useMemo(
    () => gps.fix && heightsFt(gps.fix.at, green, pin, grid),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pin is re-parsed each render; pinKey stands for it
    [gps.fix, green, pinKey, grid],
  );
  const playsLike = yards && heights ? playsLikeShown(yards, heights) : undefined;

  // One log line per new fix, with what the screen showed for it (this effect also runs on the 1 s tick).
  const logged = useRef<Fix | null>(null);
  // the 2 min hold after a hand pick (memory only: no hold after a restart), and the hole an auto change already left
  const lastHandAt = useRef<number>(undefined);
  const autoFrom = useRef<number>(undefined);
  useEffect(() => {
    const f = gps.fix;
    if (!f || !yards || round?.status !== "playing" || f === logged.current) return;
    logged.current = f;
    const line = {
      kind: "fix",
      t: f.time,
      // the clock the shown yards were judged with (stale = now - t > 10 s), so a replay gets the same answer
      now: gps.now,
      lon: f.at[0],
      lat: f.at[1],
      acc: f.accuracyM,
      precise: gps.precise,
      hole: holeNo,
      pin,
      // so a replay can rebuild a tap-only hole
      ...(green ? (isTap(green) ? { green: "tap", tap: green } : { green: "polygon" }) : {}),
      shown: yards,
      youFt: heights?.youFt ?? null,
      pinFt: heights?.pinFt ?? null,
    };
    log(line).then(
      () => setLogError(undefined),
      (e: Error) => setLogError(e.message),
    );

    // auto hole change, on good fixes only; autoFrom stops a second change before the round re-reads
    if (!course || !round || yards.kind !== "yards" || yards.weak || yards.stale) return;
    if (!canAutoChange(Date.now(), lastHandAt.current) || autoFrom.current === holeNo) return;
    const to = nextHoleAt(f.at, holeNo, course.features.holes, course.features.tees, course.features.greens);
    if (to === holeNo) return;
    autoFrom.current = holeNo;
    // logged now, not after the save, so it sits right after the fix line that caused it (the replay checks that pair)
    log({ kind: "hole", from: holeNo, to, by: "auto", t: f.time }).catch((e: Error) => setLogError(e.message));
    setHole(db, round.id, to).catch(saveFailedAlert);
  }, [gps.fix, gps.now, gps.precise, holeNo, pin, green, yards, heights, log, round, course, db]);

  if (roundError || courseError)
    return (
      <Message
        text="This round couldn't be read. Nothing was deleted. Go back to Play and open it again; if that fails, close the app and open it again."
        detail={(roundError ?? courseError)!.message}
        back
      />
    );
  if (round === undefined) return null;
  if (round === null || round.status !== "playing") return <Message text="This round isn't open any more." back />;
  if (course === undefined) return null;
  if (course === null)
    return (
      <Message
        text="This course isn't on the phone any more, so this round has no yards. End it, or save the course again from Search."
        back
        onEnd={() => endRound(db, round.id).then(() => router.dismissTo("/"), saveFailedAlert)}
      />
    );

  const goTo = (n: number) => {
    lastHandAt.current = Date.now();
    autoFrom.current = undefined;
    log({ kind: "hole", from: holeNo, to: n, by: "hand", t: Date.now() }).catch((e: Error) => setLogError(e.message));
    setHole(db, round.id, n).catch(saveFailedAlert);
  };
  const pickHole = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: "Go to hole",
        options: [...holes.map((h) => `Hole ${h.index}`), "Cancel"],
        cancelButtonIndex: holes.length,
      },
      (i) => i < holes.length && goTo(holes[i].index),
    );
  const close = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: ["Pause, finish later", "End round", "Delete round", "Keep playing"],
        cancelButtonIndex: 3,
      },
      (i) => {
        if (i === 0) router.dismissTo("/");
        if (i === 1) endRound(db, round.id).then(() => router.dismissTo("/"), saveFailedAlert);
        if (i === 2) confirmDelete();
      },
    );
  const confirmDelete = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: "Delete this round?",
        message: `Your round at ${course.name} and its GPS fix log are deleted from this phone. This can't be undone. The course stays saved.`,
        options: ["Delete round", "Keep it"],
        cancelButtonIndex: 1,
      },
      (i) => {
        if (i !== 0) return;
        // leave first; deleteRound stops the fix log before deleting the file, so a late fix can't recreate it
        router.dismissTo("/");
        deleteRound(db, round.id).catch((e: Error) => Alert.alert("That couldn't be deleted", `If the round is still on Play, open it and try again.\n\n${e.message}`));
      },
    );
  const addLaser = () =>
    Alert.prompt(
      "Laser reading",
      `Yards your laser shows to the pin on hole ${holeNo}. Saved in the fix log next to what the app shows.`,
      (text) => {
        const laserYd = Number(text);
        if (!Number.isFinite(laserYd) || laserYd <= 0) return;
        log({
          kind: "laser",
          t: Date.now(),
          laserYd,
          hole: holeNo,
          pin,
          shown: yards,
          fixT: gps.fix?.time,
        }).catch((e: Error) => setLogError(e.message));
      },
      "plain-text",
      "",
      "number-pad",
    );
  const shareLog = async () => {
    const file = fixLogFile(round.id);
    if (!file.exists) return Alert.alert("No fixes logged yet", "The log starts with the first GPS fix on this round.");
    // the log itself is fine here, so not the "couldn't be written" line
    await Share.share({ url: file.uri }).catch((e: Error) => Alert.alert("The fix log couldn't be shared", `Try again.\n\n${e.message}`));
  };

  const openMap = () => router.push({ pathname: "/round/[id]/map", params: { id: round.id } });
  const first = holes[0]?.index;
  const last = holes[holes.length - 1]?.index;
  const note = !gps.allowed
    ? gps.allowed === false && "Location is off for Single Digit. Turn it on in Settings to see yards."
    : gps.error
      ? `GPS isn't answering: ${gps.error}`
      : yards?.kind === "away"
        ? `You're ${yards.miles} mi from the course. Yards show when you're there.`
        : yards?.kind === "notMapped"
          ? `Hole ${holeNo} isn't mapped in OpenStreetMap yet. Tap the middle of its green on the map to get yards.`
          : yards?.kind === "yards" && yards.weak
            ? gps.precise
              ? `Weak GPS${yards.weak.plusMinusYd !== undefined ? ` · ±${yards.weak.plusMinusYd} yd` : ""}. Yards may be off.`
              : "Precise Location is off, so yards are rough. Turn it on in Settings › Single Digit › Location."
            : null;
  const stale = yards?.kind === "yards" && yards.stale;
  const playsLikeCard = playsLike ? (
    <View
      style={[styles.playsLike, (stale || (yards?.kind === "yards" && yards.weak)) && styles.stale]}
      accessible
      accessibilityLabel={`Plays like ${playsLike.yd} yards, ${playsLike.text}${stale ? ", waiting for a fresh fix" : ""}`}
    >
      <Text style={[styles.colLabel, styles.onGreenFill]}>PLAYS LIKE</Text>
      <Text style={styles.playsLikeNumber}>{playsLike.yd}</Text>
      <Text style={styles.playsLikeText}>{playsLike.text}</Text>
    </View>
  ) : null;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          onPress={close}
          style={styles.iconButton}
          accessibilityRole="button"
          accessibilityLabel="Close round"
        >
          <Text style={styles.icon}>✕</Text>
        </Pressable>
        <View style={styles.titleRow}>
          <Arrow
            label="Previous hole"
            glyph="‹"
            disabled={!hole || holeNo <= first}
            onPress={() => goTo(holes[holes.indexOf(hole!) - 1].index)}
          />
          <Pressable
            onPress={pickHole}
            disabled={!holes.length}
            accessibilityRole="button"
            accessibilityHint="Opens the hole picker"
          >
            <Text style={styles.title}>{holes.length ? `Hole ${holeNo}` : "Not mapped"}</Text>
            <Text style={styles.sub}>{[par && `Par ${par}`, course.name].filter(Boolean).join(" · ")}</Text>
          </Pressable>
          <Arrow
            label="Next hole"
            glyph="›"
            disabled={!hole || holeNo >= last}
            onPress={() => goTo(holes[holes.indexOf(hole!) + 1].index)}
          />
        </View>
        <View style={styles.iconButton} />
      </View>

      {note ? (
        <Note text={note}>
          {gps.allowed === false || (!gps.precise && gps.allowed) ? (
            <Pressable onPress={() => Linking.openSettings()} style={styles.textButton} accessibilityRole="link">
              <Text style={styles.link}>Open Settings</Text>
            </Pressable>
          ) : null}
          {yards?.kind === "notMapped" ? (
            <Pressable onPress={openMap} style={styles.textButton} accessibilityRole="button">
              <Text style={styles.link}>Tap the middle of the green</Text>
            </Pressable>
          ) : null}
        </Note>
      ) : null}

      <View style={styles.body}>
        {yards?.kind === "yards" && yards.source === "tap" ? (
          <>
            <View style={[styles.pinBlock, stale && styles.stale]} accessible accessibilityLabel={`${yards.center} yards to your tap${stale ? ", waiting for a fresh fix" : ""}`}>
              <Text style={styles.colLabel}>YOUR TAP</Text>
              <Text style={styles.bigNumber}>{yards.center}</Text>
            </View>
            <Text style={styles.sub}>
              {stale ? "Waiting for a fresh GPS fix…" : "To the green you tapped. Move it from the map."}
            </Text>
            {playsLikeCard}
            {hazard ? (
              <Text style={[styles.hazard, stale && styles.stale]} accessibilityLabel={hazardLabel(hazard)}>
                {hazardText(hazard)}
              </Text>
            ) : null}
          </>
        ) : yards?.kind === "yards" ? (
          <>
            {Array.isArray(pin) ? (
              <View style={[styles.pinBlock, stale && styles.stale]} accessible accessibilityLabel={`${yards.toPin} yards to your pin${stale ? ", waiting for a fresh fix" : ""}`}>
                <Text style={styles.colLabel}>TO YOUR PIN</Text>
                <Text style={styles.bigNumber}>{yards.toPin}</Text>
              </View>
            ) : null}
            <View
              style={[styles.block, stale && styles.stale]}
              accessibilityRole="radiogroup"
              accessibilityLabel="Pin position"
            >
              {PINS.map(({ pin: p, label }) => {
                const value = yards[p];
                const selected = !yards.onGreen && p === pin;
                if (yards.onGreen && p !== "center") return <View key={p} style={styles.col} />;
                return (
                  <Pressable
                    key={p}
                    style={[styles.col, selected && styles.colSelected]}
                    onPress={() => setPin(db, round.id, holeNo, p).catch(saveFailedAlert)}
                    disabled={yards.onGreen}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`${label.toLowerCase()} ${value} yards${stale ? ", waiting for a fresh fix" : ""}`}
                  >
                    <Text style={[styles.colLabel, selected && styles.onGreenFill]}>{label}</Text>
                    {/* one line, shrunk to the column: three digits at 64 pt are wider than a third of a phone */}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[p === "center" && !Array.isArray(pin) ? styles.bigNumber : styles.number, selected && styles.onGreenFill]}
                    >
                      {value}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.sub}>
              {stale
                ? "Waiting for a fresh GPS fix…"
                : yards.onGreen
                  ? Array.isArray(pin)
                    ? "You're on the green · pin set on the map"
                    : "You're on the green"
                  : Array.isArray(pin)
                    ? "Pin set on the map. Tap front, center or back to change it."
                    : "Tap front, center or back to set today's pin"}
            </Text>
            {playsLikeCard}
            {hazard ? (
              <Text style={[styles.hazard, stale && styles.stale]} accessibilityLabel={hazardLabel(hazard)}>
                {hazardText(hazard)}
              </Text>
            ) : null}
          </>
        ) : yards?.kind === "noFix" && gps.allowed !== false ? (
          <Text style={styles.sub}>Finding you…</Text>
        ) : null}
      </View>

      <View style={styles.footer}>
        {logError ? (
          <>
            <Text style={styles.sub}>The fix log couldn&apos;t be written. Yards still work.</Text>
            <Text selectable style={[styles.detail, styles.center]}>
              {logError}
            </Text>
          </>
        ) : null}
        <Pressable
          style={styles.primary}
          onPress={openMap}
          accessibilityRole="button"
        >
          <Text style={styles.primaryText}>Map</Text>
        </Pressable>
        <View style={styles.footerRow}>
          <Pressable style={styles.secondary} onPress={addLaser} accessibilityRole="button">
            <Text style={styles.secondaryText}>Add laser reading</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={shareLog} accessibilityRole="button">
            <Text style={styles.secondaryText}>Share fix log</Text>
          </Pressable>
        </View>
        <Text style={styles.attribution}>Course data © OpenStreetMap contributors</Text>
        {playsLike ? <Text style={styles.attribution}>Elevation: USGS 3DEP</Text> : null}
      </View>
    </SafeAreaView>
  );
}

// The banner under the header, said by VoiceOver when it appears or changes; not again when only its live figures
// change (the "· ±N yd" clause, which also comes and goes, and "N mi"), which can be every fix. A new hole number is said.
function Note({ text, children }: { text: string; children: React.ReactNode }) {
  useAnnounce(text, text.replace(/ · ±\d+ yd|[\d.]+ mi/g, ""));
  return (
    <View style={styles.note}>
      <Text style={styles.noteText}>{text}</Text>
      {children}
    </View>
  );
}

function Arrow({
  label,
  glyph,
  disabled,
  onPress,
}: {
  label: string;
  glyph: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={styles.iconButton}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.arrow, disabled && styles.disabled]}>{glyph}</Text>
    </Pressable>
  );
}

const saveFailedAlert = (e: Error) =>
  Alert.alert("That couldn't be saved", `Try again. If it keeps failing, close the app and open it again.\n\n${e.message}`);

function Message({ text, detail, back, onEnd }: { text: string; detail?: string; back?: boolean; onEnd?: () => void }) {
  return (
    <SafeAreaView style={[styles.screen, styles.pad]}>
      <Text style={styles.body15}>{text}</Text>
      {detail ? (
        <Text selectable style={styles.detail}>
          {detail}
        </Text>
      ) : null}
      {onEnd ? (
        <Pressable onPress={onEnd} style={styles.primary} accessibilityRole="button">
          <Text style={styles.primaryText}>End round</Text>
        </Pressable>
      ) : null}
      {back ? (
        <Pressable onPress={() => router.dismissTo("/")} style={styles.textButton} accessibilityRole="link">
          <Text style={styles.link}>Back to Play</Text>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  pad: { padding: 20, gap: 14 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  titleRow: { flexDirection: "row", alignItems: "center" },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  icon: { fontSize: 20, color: color.ink },
  arrow: { fontSize: 32, color: color.green },
  disabled: { color: color.line },
  title: { fontSize: 22, fontWeight: "700", color: color.ink, textAlign: "center" },
  sub: { fontSize: 14, color: color.muted, textAlign: "center" },
  note: {
    marginHorizontal: 20,
    marginTop: 8,
    padding: 12,
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: color.note,
    borderColor: color.noteBorder,
  },
  noteText: { fontSize: 15, color: color.ink },
  link: { fontSize: 15, fontWeight: "600", color: color.green },
  textButton: { minHeight: 44, justifyContent: "center" },
  primary: { minHeight: 56, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { fontSize: 17, fontWeight: "700", color: color.onInk },
  body: { flex: 1, justifyContent: "center", paddingHorizontal: 20, gap: 12 },
  body15: { fontSize: 15, color: color.ink },
  block: { flexDirection: "row", gap: 8 },
  col: {
    flex: 1,
    minHeight: 120,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.green,
    backgroundColor: color.card,
  },
  colSelected: { backgroundColor: color.green },
  pinBlock: { alignItems: "center" },
  colLabel: { fontSize: 13, fontWeight: "700", color: color.green },
  number: { fontSize: 40, fontWeight: "700", color: color.ink, fontVariant: ["tabular-nums"] },
  bigNumber: { fontSize: 64, fontWeight: "800", color: color.ink, fontVariant: ["tabular-nums"] },
  onGreenFill: { color: color.onGreen },
  // the one solid green card (design: plays-like 44 / 700)
  playsLike: { alignItems: "center", padding: 12, borderRadius: 16, backgroundColor: color.green },
  playsLikeNumber: { fontSize: 44, fontWeight: "700", color: color.onGreen, fontVariant: ["tabular-nums"] },
  playsLikeText: { fontSize: 15, fontWeight: "600", color: color.onGreen },
  hazard: { fontSize: 17, fontWeight: "600", color: color.ink, textAlign: "center", fontVariant: ["tabular-nums"] },
  // muted: an old fix (phone was locked, or no update for 10 s) until a fresh one arrives
  // dimmed, not faded out: ink on paper stays 6.3:1; white on the green card is 3.8:1, AA only for its 44 pt number; the "Waiting…" line says why
  stale: { opacity: 0.7 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.paper,
  },
  footerRow: { flexDirection: "row", gap: 8 },
  secondary: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.green,
  },
  secondaryText: { fontSize: 15, fontWeight: "600", color: color.green },
  detail: { fontSize: 12, color: color.muted },
  center: { textAlign: "center" },
  attribution: { fontSize: 11, color: color.muted, textAlign: "center" },
});
