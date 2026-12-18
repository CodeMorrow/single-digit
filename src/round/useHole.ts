// What both round screens (Round and Map) derive from the round and its course: the hole you're on, its green and today's pin.
import { useMemo } from "react";
import type { useCourse } from "@/data/hooks";
import type { Round } from "@/data/rounds";
import { type Pin, holeGreen } from "./yards";

export type LiveCourse = NonNullable<ReturnType<typeof useCourse>["data"]>;

export function useHole(round: Round | null | undefined, course: LiveCourse | null | undefined) {
  // parsed once per saved value, so `pin` keeps its identity across renders and can be a memo dependency
  const pinsJson = round?.pins;
  const pins = useMemo<Record<string, Pin>>(() => (pinsJson ? JSON.parse(pinsJson) : {}), [pinsJson]);
  const holes = course?.features.holes ?? [];
  // falls back to the first hole if the stored one isn't in the list (e.g. the course was saved again)
  const hole = holes.find((h) => h.index === round?.current_hole) ?? holes[0];
  const holeNo = hole?.index ?? round?.current_hole ?? 1;
  const tap = course?.taps.find((t) => t.hole === holeNo)?.at;
  // a mapped polygon, the golfer's tap, or undefined when the hole isn't mapped
  const green = course ? holeGreen(hole?.greenId, course.features.greens, tap) : undefined;
  const pin: Pin = pins[holeNo] ?? "center";
  return { holes, hole, holeNo, tap, green, pin };
}
