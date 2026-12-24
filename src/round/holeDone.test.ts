import { afterSave, forgetAutoMove, noteAutoMove, openingHole, savedFairway, saveStep } from "./holeDone";

const none = () => false;

test("opens on the hole just left only while it's unscored and you're still on the next one", () => {
  expect(openingHole("a", 8, none)).toBe(8);
  noteAutoMove("a", 7, 8);
  expect(openingHole("a", 8, none)).toBe(7);
  expect(openingHole("a", 8, (h) => h === 7)).toBe(8);
  expect(openingHole("a", 9, none)).toBe(9);
  expect(openingHole("b", 8, none)).toBe(8);
  forgetAutoMove("a");
  expect(openingHole("a", 8, none)).toBe(8);
});

test("saving moves on from the current hole only, and the last hole finishes", () => {
  const holes = [1, 2, 3];
  expect(afterSave(holes, 1, 1)).toBe(2);
  expect(afterSave(holes, 2, 2)).toBe(3);
  expect(afterSave(holes, 1, 2)).toBe(2);
  expect(afterSave(holes, 2, 1)).toBe(1);
  expect(afterSave(holes, 3, 3)).toBeUndefined();
  expect(afterSave(holes, 3, 1)).toBe(1);
});

test("save closes the sheet, ends the round, or moves it on first", () => {
  expect(saveStep(false, 3, 4)).toEqual({ to: 4 });
  expect(saveStep(false, 8, 8)).toBe("back"); // scored another hole: the round stays put
  expect(saveStep(false, 18, undefined)).toBe("finish");
  expect(saveStep(true, 1, undefined)).toBe("back"); // fixing a finished round never ends it again
});

test("a par 3 saves no fairway", () => {
  expect(savedFairway(3, "left")).toBeNull();
  expect(savedFairway(4, "left")).toBe("left");
  expect(savedFairway(null, "hit")).toBe("hit");
});
