import type { TeeSet } from "../data/teeSets";
import { indexProblem, teeEntry, teeForm } from "./teeForm";

const numbers = Array.from({ length: 18 }, (_, i) => i + 1);
const good = numbers.map(String);
const tee = (over: Partial<TeeSet>): TeeSet => ({
  id: "a", course_ref_id: "c", name: "Gold", colour: "Gold", rating: 67.8, slope: 118, yards: 5582,
  pars: [4, null], strokeIndexes: [7, null], updated_at: "2026-01-01", ...over,
});

test("prefill: editing shows what was saved; new takes the last saved tee, then the map", () => {
  const holes = [{ par: 5, strokeIndex: 1 }, { par: 3, strokeIndex: 2 }, { par: 9, strokeIndex: 0 }];
  expect(teeForm(holes, [], tee({}))).toEqual({
    colour: "Gold", rating: "67.8", slope: "118", yards: "5582", pars: ["4", "", ""], indexes: ["7", "", ""],
  });
  expect(teeForm(holes, [])).toEqual({ colour: null, rating: "", slope: "", yards: "", pars: ["5", "3", ""], indexes: ["1", "2", ""] });
  const newer = tee({ id: "b", pars: [3, null], strokeIndexes: [9, null], updated_at: "2026-02-01" });
  for (const tees of [[tee({}), newer], [newer, tee({})]]) {
    expect(teeForm(holes, tees)).toMatchObject({ pars: ["3", "3", ""], indexes: ["9", "2", ""], yards: "" });
  }
});

test("teeEntry: one slot per hole, blanks as null, commas in the rating", () => {
  const form = { colour: "Red", rating: "67,8", slope: "", yards: " 5100 ", pars: ["4", ""], indexes: ["", "12"] };
  expect(teeEntry(form, [1, 2])).toEqual({
    entry: { name: "Red", colour: "Red", rating: 67.8, slope: null, yards: 5100, pars: [4, null], strokeIndexes: [null, 12] },
  });
});

test.each([
  [{ colour: null }, /color/],
  [{ rating: "19.9" }, /Rating/],
  [{ rating: "67.85" }, /Rating/],
  [{ slope: "156" }, /Slope/],
  [{ slope: "1e2" }, /Slope/],
  [{ yards: "" }, /yards/],
  [{ yards: "0" }, /yards/],
  [{ pars: ["4", "7"] }, /Par on hole 11/],
  [{ indexes: ["0", ""] }, /Index on hole 10/],
])("teeEntry refuses %j", (over, problem) => {
  const form = { colour: "Red", rating: "", slope: "", yards: "5100", pars: ["", ""], indexes: ["", ""], ...over };
  expect(teeEntry(form, [10, 11])).toEqual({ problem: expect.stringMatching(problem) });
});

test("indexProblem", () => {
  expect(indexProblem(good, numbers)).toBeNull();
  const repeated = good.map((n, i) => (i === 9 ? "12" : n));
  expect(indexProblem(repeated, numbers)).toEqual({
    text: "Index 12 is on holes 10 and 12, and 10 is missing. Scores stay gross until this is fixed.",
    bad: [9, 11],
  });
  expect(indexProblem(good.map((n, i) => (i === 2 ? "19" : n)), numbers)).toMatchObject({ bad: [2] });
  expect(indexProblem(good.map((n, i) => (i === 2 ? "" : n)), numbers)?.text).toMatch(/Every hole/);
  expect(indexProblem(good.slice(0, 9), numbers.slice(0, 9))?.text).toMatch(/18-hole/);
  expect(indexProblem([...good, "19"], [...numbers, 19])?.text).toMatch(/18-hole/);
});

test("limits: the edges save and prefill, one past them doesn't", () => {
  expect(teeForm([{ par: 6, strokeIndex: 99 }, { par: 4.5 }, {}], []).pars).toEqual(["6", "", ""]);
  expect(teeForm([{ par: 6, strokeIndex: 99 }], []).indexes).toEqual(["99"]);
  // a saved tee with fewer slots than the course isn't topped up from the map
  expect(teeForm([{ par: 4 }, { par: 4 }, { par: 4 }], [], tee({})).pars).toEqual(["4", "", ""]);
  const form = { colour: "Red", rating: "90", slope: "55", yards: "9999", pars: ["3", "6"], indexes: ["1", "99"] };
  expect(teeEntry(form, [1, 2])).toHaveProperty("entry");
  expect(teeEntry({ ...form, rating: "20", slope: "155", yards: "1" }, [1, 2])).toHaveProperty("entry");
  for (const over of [{ rating: "90.1" }, { slope: "54" }, { yards: "10000" }, { pars: ["2", "4"] }]) {
    expect(teeEntry({ ...form, ...over }, [1, 2])).toHaveProperty("problem");
  }
});

test("indexProblem: 0 is off the card, and a missing 1 is named", () => {
  expect(indexProblem(good.map((n, i) => (i === 2 ? "0" : n)), numbers)).toMatchObject({ bad: [2] });
  expect(indexProblem(good.map((n, i) => (i === 0 ? "2" : n)), numbers)?.text).toMatch(/and 1 is missing/);
});
