import { useMemo, useState } from "react";
import { ActionSheetIOS, Alert, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { useCourse, useRound } from "@/data/hooks";
import { deleteRound, endRound, setPin } from "@/data/rounds";
import { holeStrokesText, roundStrokes } from "@/golf/roundStrokes";
import { fixLog, fixLogFile } from "@/round/fixLog";
import { useFix } from "@/round/useFix";
import { useHole } from "@/round/useHole";
import { useMark } from "@/round/useMark";
import { useRoundLog } from "@/round/useRoundLog";
import { type FcbPin, hazardLabel, hazardText, hazardsInPlay, roundYards } from "@/round/yards";
import { Chevron, Close } from "@/Icons";
import { MarkStrip } from "@/MarkStrip";
import { saveFailedAlert } from "@/saveFailedAlert";
import { showScorecard } from "@/showScorecard";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

// big numbers grow with Dynamic Type only this far, so the screen still fits
const NUMBER_MAX_SCALE = 1.2;
// header, banner and footer don't scroll, so they stop here to leave the yards on screen; column labels too, so they don't wrap mid-word
const CHROME_MAX_SCALE = 1.4;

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
  useAnnounce(logError ? "The GPS track couldn't be written. Yards still work." : undefined);
  const log = useMemo(() => fixLog(id), [id]);

  const { holes, hole, holeNo, green, pin } = useHole(round, course);
  // par from the tee-off snapshot (round.pars, in play order), not the course as saved now
  const par = hole && round?.pars ? (JSON.parse(round.pars) as (number | null)[])[holes.indexOf(hole)] : undefined;
  const card = hole && round ? roundStrokes(round) : undefined;
  const strokeIndex = card?.indexes[holes.indexOf(hole!)];
  const strokes = card?.strokes?.[holes.indexOf(hole!)];
  // the course name makes way for the stroke index, so the line isn't cut off
  const subtitle = [
    par && `Par ${par}`,
    strokeIndex && `index ${strokeIndex}`,
    strokes !== undefined && holeStrokesText(strokes),
    !strokeIndex && course?.name,
  ];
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
  const hazard = useMemo(
    () => (inPlay && course && green && gps.fix ? hazardsInPlay(gps.fix.at, green, pin, course.features)[0] : undefined),
    [inPlay, course, green, gps.fix, pin],
  );
  const marking = useMark({ round, course, hole, holeNo, green, pin, gps, yards });
  const { heights, playsLike, club } = marking;
  useAnnounce(marking.error ? "Your clubs couldn't be read. Yards still work." : undefined);
  const { goTo } = useRoundLog({
    db,
    round,
    course,
    gps,
    yards,
    heights,
    holeNo,
    pin,
    green,
    log,
    onLogError: setLogError,
    onSaveError: saveFailedAlert,
  });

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
        text="This course isn't on the phone any more, so this round has no yards. End it, or save the course again from Find a course."
        back
        onEnd={() => endRound(db, round.id).then(() => showScorecard(round.id), saveFailedAlert)}
      />
    );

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
        options: ["Pause, finish later", "End round, see scorecard", "Delete round", "Keep playing"],
        cancelButtonIndex: 3,
      },
      (i) => {
        if (i === 0) router.dismissTo("/");
        if (i === 1) endRound(db, round.id).then(() => showScorecard(round.id), saveFailedAlert);
        if (i === 2) confirmDelete();
      },
    );
  const confirmDelete = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: "Delete this round?",
        message: `Your round at ${course.name} and its GPS track are deleted from this phone. This can't be undone. The course stays saved.`,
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
      "Laser rangefinder",
      `Yards your rangefinder shows to the pin on hole ${holeNo}. Saved in the GPS track next to what the app shows.`,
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
    if (!file.exists) return Alert.alert("No GPS track yet", "It starts with the first GPS fix on this round.");
    // the log itself is fine here, so not the "couldn't be written" line
    await Share.share({ url: file.uri }).catch((e: Error) => Alert.alert("The GPS track couldn't be shared", `Try again.\n\n${e.message}`));
  };

  const openMap = () => router.push({ pathname: "/round/[id]/map", params: { id: round.id } });
  const onGreen = yards?.kind === "yards" && yards.onGreen;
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
  const swing = club && club.swing !== "full" ? `${club.swing} swing` : undefined;
  const cardLabel = [
    playsLike && `Plays like ${playsLike.yd} yards, ${playsLike.text}`,
    club && `club ${club.club.name}${swing ? `, ${swing}` : ""}`,
    stale && "waiting for a fresh fix",
  ];
  const playsLikeCard = playsLike || club ? (
    <View
      style={[styles.playsLike, (stale || (yards?.kind === "yards" && yards.weak)) && styles.stale]}
      accessible
      accessibilityLabel={cardLabel.filter(Boolean).join(", ")}
    >
      {playsLike ? (
        <View style={styles.cardColumn}>
          <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.colLabel, styles.onGreenFill]}>PLAYS LIKE</Text>
          <Text style={styles.playsLikeNumber} maxFontSizeMultiplier={NUMBER_MAX_SCALE}>{playsLike.yd}</Text>
          <Text style={styles.playsLikeText}>{playsLike.text}</Text>
        </View>
      ) : null}
      {club ? (
        <View style={[styles.cardColumn, styles.shrink]}>
          <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.colLabel, styles.onGreenFill]}>CLUB</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.playsLikeNumber} maxFontSizeMultiplier={NUMBER_MAX_SCALE}>
            {club.club.name}
          </Text>
          {swing ? <Text style={styles.playsLikeText}>{swing}</Text> : null}
        </View>
      ) : null}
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
          <Close color={color.ink} />
        </Pressable>
        <View style={[styles.titleRow, styles.shrink]}>
          <Arrow
            label="Previous hole"
            back
            disabled={!hole || holeNo <= first}
            onPress={() => goTo(holes[holes.indexOf(hole!) - 1].index)}
          />
          <Pressable
            onPress={pickHole}
            style={styles.shrink}
            disabled={!holes.length}
            accessibilityRole="button"
            accessibilityHint="Opens the hole picker"
          >
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.title}>{holes.length ? `Hole ${holeNo}` : "Not mapped"}</Text>
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.sub} numberOfLines={1}>{subtitle.filter(Boolean).join(" · ")}</Text>
          </Pressable>
          <Arrow
            label="Next hole"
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
              <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.link}>Open Settings</Text>
            </Pressable>
          ) : null}
          {yards?.kind === "notMapped" ? (
            <Pressable onPress={openMap} style={styles.textButton} accessibilityRole="button">
              <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.link}>Tap the middle of the green</Text>
            </Pressable>
          ) : null}
        </Note>
      ) : null}

      {/* scrolls only when it doesn't fit (small phone, large text); otherwise centered as before */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {yards?.kind === "yards" && yards.source === "tap" ? (
          <>
            <View style={[styles.pinBlock, stale && styles.stale]} accessible accessibilityLabel={`${yards.center} yards to your tap${stale ? ", waiting for a fresh fix" : ""}`}>
              <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.colLabel}>YOUR TAP</Text>
              <Text style={styles.bigNumber} maxFontSizeMultiplier={NUMBER_MAX_SCALE}>{yards.center}</Text>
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
                <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.colLabel}>TO YOUR PIN</Text>
                <Text style={styles.bigNumber} maxFontSizeMultiplier={NUMBER_MAX_SCALE}>{yards.toPin}</Text>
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
                    <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.colLabel, selected && styles.onGreenFill]}>{label}</Text>
                    {/* one line, shrunk to the column: three digits at 68 pt are wider than a third of a phone */}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      maxFontSizeMultiplier={NUMBER_MAX_SCALE}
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
        {hole ? (
          <MarkStrip marking={marking} />
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {marking.error ? <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.sub}>Your clubs couldn&apos;t be read. Yards still work.</Text> : null}
        {logError ? (
          <>
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.sub}>The GPS track couldn&apos;t be written. Yards still work.</Text>
            <Text selectable maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.detail, styles.center]}>
              {logError}
            </Text>
          </>
        ) : null}
        {hole && marking.blocked ? <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.sub}>{marking.blocked}</Text> : null}
        <View style={styles.footerRow}>
          <Pressable style={[styles.secondary, styles.tall]} onPress={openMap} accessibilityRole="button">
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.secondaryText}>Map</Text>
          </Pressable>
          {/* fixed places, so GPS jitter at the green's edge can't swap them under a thumb; only the fill moves */}
          {hole ? (
            <>
              <Pressable
                style={[onGreen ? [styles.secondary, styles.tall] : [styles.primary, styles.grow], marking.blocked && styles.disabled]}
                onPress={marking.mark}
                disabled={!!marking.blocked}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!marking.blocked }}
              >
                <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={onGreen ? styles.secondaryText : styles.primaryText}>Mark ball</Text>
              </Pressable>
              <Pressable
                style={onGreen ? [styles.primary, styles.grow] : [styles.secondary, styles.tall]}
                onPress={() => router.push({ pathname: "/round/[id]/done", params: { id: round.id } })}
                accessibilityRole="button"
              >
                <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={onGreen ? styles.primaryText : styles.secondaryText}>Hole done</Text>
              </Pressable>
            </>
          ) : null}
        </View>
        <View style={styles.footerRow}>
          <Pressable style={styles.secondary} onPress={addLaser} accessibilityRole="button">
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.secondaryText}>Add laser yards</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={shareLog} accessibilityRole="button">
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.secondaryText}>Share GPS track</Text>
          </Pressable>
        </View>
        <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.attribution}>Course data © OpenStreetMap contributors</Text>
        {playsLike ? <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.attribution}>Elevation: USGS 3DEP</Text> : null}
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
      <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.noteText}>{text}</Text>
      {children}
    </View>
  );
}

function Arrow({
  label,
  back,
  disabled,
  onPress,
}: {
  label: string;
  back?: boolean;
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
      <View style={disabled && styles.disabled}>
        <Chevron back={back} color={disabled ? color.muted : color.green} />
      </View>
    </Pressable>
  );
}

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
  // a long course name gets cut with … so the › arrow stays on screen
  shrink: { flexShrink: 1 },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.45 },
  title: { ...font.display, fontSize: size.heading, color: color.ink, textAlign: "center" },
  sub: { ...font.regular, fontSize: size.body, color: color.muted, textAlign: "center" },
  note: {
    marginHorizontal: 20,
    marginTop: 8,
    padding: 12,
    gap: 6,
    borderRadius: radius.card,
    borderWidth: 1,
    backgroundColor: color.note,
    borderColor: color.noteBorder,
  },
  noteText: { ...font.regular, fontSize: size.body, color: color.ink },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  textButton: { minHeight: 44, justifyContent: "center" },
  primary: { minHeight: 56, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  scroll: { flex: 1 },
  body: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  body15: { ...font.regular, fontSize: size.body, color: color.ink },
  block: { flexDirection: "row", gap: 8 },
  col: {
    flex: 1,
    minHeight: 120,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.green,
    backgroundColor: color.card,
  },
  colSelected: { backgroundColor: color.green },
  pinBlock: { alignItems: "center" },
  colLabel: { ...font.bold, fontSize: size.label, color: color.green },
  number: { ...font.display, fontSize: size.yardage, color: color.ink, fontVariant: ["tabular-nums"] },
  bigNumber: { ...font.display, fontSize: size.center, color: color.ink, fontVariant: ["tabular-nums"] },
  onGreenFill: { color: color.onGreen },
  // the one solid green card (design: plays-like 44 / 700)
  playsLike: { flexDirection: "row", justifyContent: "space-around", gap: 12, padding: 12, borderRadius: radius.hero, backgroundColor: color.green },
  cardColumn: { alignItems: "center" },
  playsLikeNumber: { ...font.display, fontSize: size.playsLike, color: color.onGreen, fontVariant: ["tabular-nums"] },
  playsLikeText: { ...font.semibold, fontSize: size.body, color: color.onGreen },
  hazard: { ...font.semibold, fontSize: size.button, color: color.ink, textAlign: "center", fontVariant: ["tabular-nums"] },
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
  grow: { flex: 1 },
  tall: { minHeight: 56 },
  secondary: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.green,
  },
  secondaryText: { ...font.semibold, fontSize: size.body, color: color.green },
  detail: { ...font.regular, fontSize: size.label, color: color.muted },
  center: { textAlign: "center" },
  attribution: { ...font.regular, fontSize: size.caption, color: color.muted, textAlign: "center" },
});
