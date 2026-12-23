import { indexText, parseIndex } from "./indexText";

test.each<[string, number | null | undefined]>([
  ["", null],
  ["  ", null],
  ["8.4", 8.4],
  [" 8,4 ", 8.4],
  ["12", 12],
  ["12.", 12],
  ["+2.1", -2.1],
  ["+0", 0],
  ["-2.1", undefined],
  ["+", undefined],
  ["8.45", undefined],
  ["100", undefined],
  [".4", undefined],
  ["abc", undefined],
  ["1e1", undefined],
])("parses %j", (text, value) => expect(parseIndex(text)).toBe(value));

test("shows a plus handicap with its sign", () => {
  expect([indexText(8), indexText(0), indexText(-2.1), indexText(-2)]).toEqual(["8.0", "0.0", "+2.1", "+2.0"]);
});
