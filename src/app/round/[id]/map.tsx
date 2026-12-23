import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { Circle, type MapPressEvent, Marker } from "react-native-maps";
import { useSQLiteContext } from "expo-sqlite";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNetworkState } from "expo-network";
import { useCourse, useRound } from "@/data/hooks";
import { setGreenTap } from "@/data/greenTaps";
import { setPin } from "@/data/rounds";
import { M_PER_YD, centroid, greenEnd, holeCamera, type LonLat, pinPoint, pointAtYd, pointInPolygon, teeEnd } from "@/geo/geo";
import { useFix } from "@/round/useFix";
import { useHole } from "@/round/useHole";
import { useMark } from "@/round/useMark";
import { hazardLabel, hazardText, hazardsInPlay, isTap, pointYards, roundYards } from "@/round/yards";
import { Chevron } from "@/Icons";
import { MarkStrip } from "@/MarkStrip";
import { saveFailedAlert } from "@/saveFailedAlert";
import { color, font, radius, size } from "@/theme";
import { useAnnounce } from "@/useAnnounce";

const RINGS_YD = [100, 50];
const latLng = (p: LonLat) => ({ latitude: p[1], longitude: p[0] });

// Hole map: satellite, turned tee to green; you, the pin and rings around it.
// A tap on the green sets the pin; any other tap measures, and tapping the measured point clears it.
// A hole with no green: the first tap saves it (green_tap). A tap-only green: taps always measure; Move green re-taps it.
export default function HoleMap() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: round } = useRound(id);
  const { data: course } = useCourse(round?.course_ref_id ?? "");
  const gps = useFix();
  const net = useNetworkState();
  const noSignal = net.isConnected === false ? "No signal, so the satellite photo may not load. The yards still work." : null;
  useAnnounce(noSignal);
  const map = useRef<MapView>(null);
  const db = useSQLiteContext();
  // tagged with its hole, so a point never carries over to the next hole
  const [tapped, setTapped] = useState<{ hole: number; at: LonLat } | null>(null);
  // Move green armed for this hole: the next tap saves the green again
  const [moving, setMoving] = useState<number | null>(null);
  // the strip shows here only after marking from this map, so it doesn't cover the hole while you're just looking
  const [markedHole, setMarkedHole] = useState<number | null>(null);

  const { hole, holeNo, tap, green: found, pin } = useHole(round, course);
  const greens = course?.features.greens ?? [];
  const tapGreen = found && isTap(found) ? found : undefined;
  const green = found && !isTap(found) ? found : undefined;
  // the golfer's own tap made this green (alone, or by landing in a mapped polygon): Move green can redo it
  const fromTap = !!tap && !greens.some((g) => g.id === hole?.greenId);
  const placing = !found || moving === holeNo;
  const you = gps.fix?.at;

  // no hole line: north-up on the green once it's tapped, else on the whole course
  const cam =
    hole && hole.line.length
      ? holeCamera(teeEnd(hole, greens), greenEnd(hole, greens))
      : found
        ? { center: isTap(found) ? found : centroid(found), heading: 0, altitude: 300 }
        : course?.outline[0]
        ? { center: centroid(course.outline[0]), heading: 0, altitude: 1500 }
        : undefined;
  const camera = cam && { center: latLng(cam.center), heading: cam.heading, pitch: 0, altitude: cam.altitude };

  // re-aim only when the hole changes, not on every GPS tick
  const camKey = cam ? `${holeNo}:${cam.center.join(",")}` : "";
  useEffect(() => {
    if (camera) map.current?.setCamera(camera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camKey]);

  const yards =
    // also without a green: "away" turns Mark ball off
    course ? roundYards({ fix: gps.fix, now: gps.now, precise: gps.precise, outline: course.outline, green: found, pin }) : null;
  const marking = useMark({ round, course, hole, holeNo, green: found, pin, gps, yards });
  const playing = round?.status === "playing" && !!hole;
  const showStrip = playing && markedHole === holeNo && marking.marks.length > 0;
  const pinAt = tapGreen ?? (!green ? undefined : Array.isArray(pin) ? pin : pinPoint(you, green, pin));
  const toward = you ?? (hole?.line.length ? teeEnd(hole, greens) : undefined);
  const toPin = yards?.kind === "yards" ? yards.toPin : undefined;
  const point = tapped?.hole === holeNo ? tapped.at : undefined;
  const measured = point && pointYards(point, you, pinAt);
  // worked out per fix, not per 1 s tick
  const inPlay = yards?.kind === "yards" && !yards.onGreen;
  const hazards = useMemo(
    () => (inPlay && course && found && you ? hazardsInPlay(you, found, pin, course.features) : []),
    [inPlay, course, found, you, pin],
  );

  const onPress = (e: MapPressEvent) => {
    const { latitude, longitude } = e.nativeEvent.coordinate;
    const at: LonLat = [longitude, latitude];
    if (!round) return;
    if (placing) {
      setMoving(null);
      setTapped(null);
      const h = holeNo;
      setGreenTap(db, round.course_ref_id, h, at).catch((e: Error) => {
        setMoving(h); // stay armed, so the next tap tries again
        saveFailedAlert(e);
      });
    } else if (green && pointInPolygon(at, green)) setPin(db, round.id, holeNo, at).catch(saveFailedAlert);
    else setTapped({ hole: holeNo, at });
  };

  // round or course gone (deleted, or the course removed): say so instead of a blank screen.
  // course is only judged once the round has loaded: before that useCourse runs with "" and reads null.
  if (round === null || (round && course === null))
    return (
      <SafeAreaView style={[styles.screen, styles.gone]}>
        <Text style={styles.note}>This hole map isn&apos;t available any more.</Text>
        <Pressable onPress={() => router.back()} style={styles.hit} accessibilityRole="button">
          <Text style={styles.link}>Back</Text>
        </Pressable>
      </SafeAreaView>
    );
  if (!course || !camera) return <SafeAreaView style={styles.screen} />; // loading: a local read, too quick for a message

  return (
    <View style={styles.screen}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        mapType="satellite"
        initialCamera={camera}
        showsUserLocation
        showsPointsOfInterests={false}
        pitchEnabled={false}
        rotateEnabled={false}
        toolbarEnabled={false}
        onPress={onPress}
      >
        {pinAt ? (
          <>
            {RINGS_YD.map((r) => (
              <Circle key={r} center={latLng(pinAt)} radius={r * M_PER_YD} strokeColor={color.onMap} strokeWidth={1.5} />
            ))}
            {toward
              ? RINGS_YD.map((r) => (
                  <Marker key={`l${r}`} coordinate={latLng(pointAtYd(pinAt, toward, r))} anchor={{ x: 0.5, y: 0.5 }} stopPropagation>
                    <View style={styles.ringLabel}>
                      <Text style={styles.ringText}>{r}</Text>
                    </View>
                  </Marker>
                ))
              : null}
            {/* stopPropagation: a tap on the pin or a ring label must not set the pin or measure */}
            <Marker coordinate={latLng(pinAt)} title="Pin" pinColor={color.flag} stopPropagation />
          </>
        ) : null}
        {point ? (
          // stopPropagation (iOS): the tap clears the point instead of also reaching the map's onPress
          <Marker
            coordinate={latLng(point)}
            anchor={{ x: 0.5, y: 0.5 }}
            stopPropagation
            onPress={() => setTapped(null)}
            accessibilityLabel="Measured point. Tap to clear."
          >
            <View style={styles.hit}>
              <View style={styles.dot} />
            </View>
          </Marker>
        ) : null}
      </MapView>

      <SafeAreaView style={styles.top} edges={["top"]} pointerEvents="box-none">
        <Pressable style={[styles.pill, styles.back]} onPress={() => router.back()} accessibilityRole="button">
          <Chevron back color={color.ink} />
          <Text style={styles.pillText}>Yardage</Text>
        </Pressable>
        {/* the one pill that may shrink, so Yardage and Move green always fit on a 375 pt phone */}
        <View style={[styles.pill, styles.shrink]} accessible accessibilityLabel={`Hole ${holeNo}${toPin !== undefined ? `, ${toPin} yards to the pin` : ""}`}>
          <Text style={styles.pillText} numberOfLines={1}>
            Hole {holeNo}
            {toPin !== undefined ? ` · ${toPin}` : ""}
          </Text>
        </View>
        {fromTap ? (
          <Pressable
            style={[styles.pill, moving === holeNo && styles.pillOn]}
            onPress={() => setMoving(moving === holeNo ? null : holeNo)}
            accessibilityRole="button"
            accessibilityState={{ selected: moving === holeNo }}
            accessibilityHint="Your next tap on the map moves the green"
          >
            <Text style={styles.pillText}>Move green</Text>
          </Pressable>
        ) : null}
      </SafeAreaView>

      <SafeAreaView style={styles.panel} edges={["bottom"]}>
        {/* all but the buttons scrolls, so the cap can never push them off the screen */}
        <ScrollView style={styles.info} contentContainerStyle={styles.infoContent}>
          {noSignal ? <Text style={styles.note}>{noSignal}</Text> : null}
          {placing ? (
            <Text style={styles.body}>
              {found ? "Tap the middle of the green to move it." : `Hole ${holeNo} isn't mapped. Tap the middle of its green.`}
            </Text>
          ) : measured ? (
            <Text style={styles.measured} accessibilityLiveRegion="polite">
              {[
                measured.fromYou !== undefined && `${measured.fromYou} from you`,
                measured.toPin !== undefined && `${measured.toPin} to pin`,
              ]
                .filter(Boolean)
                .join(" · ") || "Waiting for GPS"}
            </Text>
          ) : showStrip ? null : (
            <Text style={styles.hint}>
              {green ? "Tap the green to set the pin. Tap anywhere else to measure." : "Tap anywhere to measure. Move green taps it again."}
            </Text>
          )}
          {yards?.kind === "yards" && yards.source === "tap" ? (
            <Text style={styles.body}>{yards.center} to your tap</Text>
          ) : yards?.kind === "yards" && !yards.onGreen ? (
            <Text style={styles.body}>
              Front {yards.front} · Center {yards.center} · Back {yards.back}
            </Text>
          ) : null}
          {hazards.slice(0, 2).map((h) => (
            <Text key={h.id} style={styles.body} accessibilityLabel={hazardLabel(h)}>
              {hazardText(h)}
            </Text>
          ))}
          {showStrip ? <MarkStrip marking={marking} /> : null}
          {playing && marking.error ? <Text style={styles.note}>Your clubs couldn&apos;t be read. Yards still work.</Text> : null}
          {playing && marking.blocked ? <Text style={styles.body}>{marking.blocked}</Text> : null}
        </ScrollView>
        {playing ? (
          <View style={styles.row}>
            <Pressable
              style={[styles.primary, styles.grow, marking.blocked && styles.disabled]}
              onPress={() => {
                setMarkedHole(holeNo);
                marking.mark();
              }}
              disabled={!!marking.blocked}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!marking.blocked }}
            >
              <Text maxFontSizeMultiplier={1.4} style={styles.primaryText}>Mark ball</Text>
            </Pressable>
            <Pressable
              style={styles.secondary}
              onPress={() => router.push({ pathname: "/round/[id]/done", params: { id: round.id } })}
              accessibilityRole="button"
            >
              <Text maxFontSizeMultiplier={1.4} style={styles.link}>Hole done</Text>
            </Pressable>
          </View>
        ) : null}
        <Text maxFontSizeMultiplier={1.4} style={styles.attribution}>© OpenStreetMap contributors · Apple Maps</Text>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.map },
  top: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", gap: 8, padding: 12 },
  pill: {
    minHeight: 44,
    paddingHorizontal: 14,
    marginTop: 8,
    borderRadius: radius.pill,
    justifyContent: "center",
    backgroundColor: color.card,
  },
  back: { flexDirection: "row", alignItems: "center", gap: 6 },
  pillOn: { borderWidth: 2, borderColor: color.green },
  shrink: { flexShrink: 1 },
  pillText: { ...font.semibold, fontSize: size.body, color: color.ink },
  ringLabel: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.small, backgroundColor: color.mapLabel },
  ringText: { ...font.bold, fontSize: size.label, color: color.onMap },
  panel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "60%",
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 8,
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderTopColor: color.line,
  },
  info: { flexGrow: 0, flexShrink: 1 },
  infoContent: { gap: 8 },
  note: { ...font.regular, fontSize: size.body, color: color.ink },
  primary: { minHeight: 56, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: color.ink },
  primaryText: { ...font.bold, fontSize: size.button, color: color.onInk },
  row: { flexDirection: "row", gap: 8 },
  grow: { flex: 1 },
  disabled: { opacity: 0.45 },
  secondary: { flex: 1, minHeight: 56, borderRadius: radius.card, borderWidth: 1, borderColor: color.green, alignItems: "center", justifyContent: "center" },
  hit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: color.onMap, backgroundColor: color.flag },
  measured: { ...font.display, fontSize: size.heading, color: color.ink, textAlign: "center", fontVariant: ["tabular-nums"] },
  hint: { ...font.regular, fontSize: size.body, color: color.ink, textAlign: "center" },
  gone: { padding: 20, gap: 14, backgroundColor: color.paper },
  link: { ...font.semibold, fontSize: size.body, color: color.green },
  body: { ...font.regular, fontSize: size.body, color: color.ink, textAlign: "center" },
  attribution: { ...font.regular, fontSize: size.caption, color: color.muted, textAlign: "center", paddingBottom: 4 },
});
