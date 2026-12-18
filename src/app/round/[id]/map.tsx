import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import MapView, { Circle, Marker } from "react-native-maps";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNetworkState } from "expo-network";
import { useCourse, useRound } from "@/data/hooks";
import { centroid, greenEnd, holeCamera, type LonLat, pinPoint, pointAtYd, teeEnd } from "@/geo/geo";
import { useFix } from "@/round/useFix";
import { type Pin, roundYards } from "@/round/yards";
import { color } from "@/theme";

const M_PER_YD = 0.9144;
const RINGS_YD = [100, 50];
const latLng = (p: LonLat) => ({ latitude: p[1], longitude: p[0] });

// Hole map, slice 2 step 2 (read only): satellite, turned tee to green; you, the pin and rings around it.
export default function HoleMap() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: round } = useRound(id);
  const { data: course } = useCourse(round?.course_ref_id ?? "");
  const gps = useFix();
  const net = useNetworkState();
  const map = useRef<MapView>(null);

  const holes = course?.features.holes ?? [];
  const greens = course?.features.greens ?? [];
  const hole = holes.find((h) => h.index === round?.current_hole) ?? holes[0];
  const holeNo = hole?.index ?? round?.current_hole ?? 1;
  const green = greens.find((g) => g.id === hole?.greenId)?.poly;
  const pins: Record<string, Pin> = round ? JSON.parse(round.pins) : {};
  const pin = pins[holeNo] ?? "center";
  const you = gps.fix?.at;

  // a course with no hole lines (step 8) gets a north-up view of the whole course for now
  const cam =
    hole && hole.line.length
      ? holeCamera(teeEnd(hole, greens), greenEnd(hole, greens))
      : course?.outline[0]
        ? { center: centroid(course.outline[0]), heading: 0, altitude: 1500 }
        : undefined;
  const camera = cam && { center: latLng(cam.center), heading: cam.heading, pitch: 0, altitude: cam.altitude, zoom: 0 };

  // re-aim only when the hole changes, not on every GPS tick
  const camKey = cam ? `${holeNo}:${cam.center.join(",")}` : "";
  useEffect(() => {
    if (camera) map.current?.setCamera(camera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camKey]);

  const yards =
    course && green
      ? roundYards({ fix: gps.fix, now: gps.now, precise: gps.precise, outline: course.outline, green, pin })
      : null;
  const pinAt = green ? pinPoint(you, green, pin) : undefined;
  const toward = you ?? (hole?.line.length ? teeEnd(hole, greens) : undefined);
  const toPin = yards?.kind === "yards" ? (yards.onGreen ? yards.center : yards[pin]) : undefined;

  if (!course || !camera) return <SafeAreaView style={styles.screen} />;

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
      >
        {pinAt ? (
          <>
            {RINGS_YD.map((r) => (
              <Circle key={r} center={latLng(pinAt)} radius={r * M_PER_YD} strokeColor="#FFFFFF" strokeWidth={1.5} />
            ))}
            {toward
              ? RINGS_YD.map((r) => (
                  <Marker key={`l${r}`} coordinate={latLng(pointAtYd(pinAt, toward, r))} anchor={{ x: 0.5, y: 0.5 }}>
                    <View style={styles.ringLabel}>
                      <Text style={styles.ringText}>{r}</Text>
                    </View>
                  </Marker>
                ))
              : null}
            <Marker coordinate={latLng(pinAt)} title="Pin" pinColor={color.flag} />
          </>
        ) : null}
      </MapView>

      <SafeAreaView style={styles.top} edges={["top"]} pointerEvents="box-none">
        <Pressable style={styles.pill} onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.pillText}>‹ Yardage</Text>
        </Pressable>
        <View style={styles.pill} accessible accessibilityLabel={`Hole ${holeNo}${toPin !== undefined ? `, ${toPin} yards to the pin` : ""}`}>
          <Text style={styles.pillText}>
            Hole {holeNo}
            {toPin !== undefined ? ` · ${toPin}` : ""}
          </Text>
        </View>
      </SafeAreaView>

      <SafeAreaView style={styles.panel} edges={["bottom"]}>
        {net.isConnected === false ? (
          <Text style={styles.note} accessibilityRole="alert">
            No signal, so the satellite photo may not load. The yards still work.
          </Text>
        ) : null}
        {!green ? <Text style={styles.body}>Hole {holeNo} isn&apos;t mapped, so there&apos;s no pin to show.</Text> : null}
        {yards?.kind === "yards" && !yards.onGreen ? (
          <Text style={styles.body}>
            Front {yards.front} · Center {yards.center} · Back {yards.back}
          </Text>
        ) : null}
        <Text style={styles.attribution}>© OpenStreetMap contributors · Apple Maps</Text>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.map },
  top: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", padding: 12 },
  pill: {
    minHeight: 44,
    paddingHorizontal: 16,
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 22,
    justifyContent: "center",
    backgroundColor: color.card,
  },
  pillText: { fontSize: 15, fontWeight: "600", color: color.ink },
  ringLabel: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, backgroundColor: "#15171A" },
  ringText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
  panel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 8,
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderTopColor: color.line,
  },
  note: { fontSize: 15, color: color.ink },
  body: { fontSize: 15, color: color.ink, textAlign: "center" },
  attribution: { fontSize: 11, color: color.muted, textAlign: "center", paddingBottom: 4 },
});
