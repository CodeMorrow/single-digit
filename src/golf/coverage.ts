import { holesWithoutHeights } from "../data/elevation";
import type { Hole } from "../sources/osm";

/** What the Course screen says was saved: the mapping line, and how many mapped holes have heights. */
export function courseCoverage(holes: Hole[], greens: number, heights: Map<string, unknown>) {
  const mapped = holes.filter((h) => h.greenId).length;
  // placeholder holes (stand-ins for unmapped ones) have no line
  const withLines = holes.filter((h) => h.line.length).length;
  const text = withLines
    ? `${holes.length} holes mapped${mapped < holes.length ? ` · ${holes.length - mapped} without a green` : ""}`
    : greens > 0
      ? "Greens only: no hole lines mapped yet"
      : "Not mapped: no holes or greens in OpenStreetMap";
  return { text, withLines, have: withLines - holesWithoutHeights(holes, heights).length };
}
