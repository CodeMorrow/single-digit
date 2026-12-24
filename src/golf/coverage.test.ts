import type { Hole } from "../sources/osm";
import { courseCoverage } from "./coverage";

const hole = (index: number, mapped: { line?: boolean; green?: boolean } = {}): Hole => ({
  id: `way/${index}`,
  index,
  line: mapped.line ? [[0, 0], [0, 1]] : [],
  greenId: mapped.green ? `way/g${index}` : undefined,
});
const none = new Map();

test("says how much of the course is mapped", () => {
  const all = [hole(1, { line: true, green: true }), hole(2, { line: true, green: true })];
  expect(courseCoverage(all, 2, none).text).toBe("2 holes mapped");
  const twoBare = [hole(1, { line: true, green: true }), hole(2, { line: true }), hole(3, { line: true })];
  expect(courseCoverage(twoBare, 1, none).text).toBe("3 holes mapped · 2 without a green");
  // placeholder holes have no line, so they don't count as mapped
  expect(courseCoverage([hole(1), hole(2)], 1, none).text).toBe("Greens only: no hole lines mapped yet");
  expect(courseCoverage([hole(1), hole(2)], 0, none).text).toBe("Not mapped: no holes or greens in OpenStreetMap");
  // a lined hole with no green beside a placeholder: every hole counts, and unmatched greens don't
  expect(courseCoverage([hole(1, { line: true }), hole(2)], 3, none).text).toBe("2 holes mapped · 2 without a green");
});

test("counts heights over holes with a line only, ignoring ids from an older map", () => {
  const holes = [hole(1, { line: true }), hole(2, { line: true }), hole(3)];
  const saved = new Map([["way/1", 0], ["way/3", 0], ["way/old", 0]]);
  expect(courseCoverage(holes, 0, saved)).toMatchObject({ withLines: 2, have: 1 });
});
