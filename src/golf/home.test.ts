import { barHeights, heroCourse, holesText, nineSoFar, singleDigitsText, toParOn } from "./home";

test("the top card is the latest played course still on the phone, else the first saved", () => {
  const courses = [{ id: "a" }, { id: "b" }];
  const rounds = [{ course_ref_id: "removed" }, { course_ref_id: "b" }, { course_ref_id: "a" }];
  expect(heroCourse(courses, rounds)).toEqual({ course: { id: "b" }, last: rounds[1] });
  expect(heroCourse(courses, [])).toEqual({ course: { id: "a" }, last: undefined });
  expect(heroCourse([], rounds).course).toBeUndefined();
});

test("single digits starts under 10", () => {
  expect(singleDigitsText(11.4)).toBe("1.5 to single digits");
  expect(singleDigitsText(10)).toBe("0.1 to single digits");
  expect(singleDigitsText(9.9)).toBe("You're in single digits");
});

test("so far shows the current nine, and the front one until the back has a score", () => {
  const card = Array.from({ length: 18 }, (_, i) => ({ par: 4, score: i < 9 ? 5 : null }));
  expect(nineSoFar(card, 7)?.first).toBe(0);
  expect(nineSoFar(card, 10)?.first).toBe(0);
  card[9].score = 4 as never;
  expect(nineSoFar(card, 11)?.first).toBe(9);
  expect(nineSoFar(card.map((h) => ({ ...h, score: null })), 10)).toBeNull();
});

test("to par says how many holes it covers when some have no par", () => {
  expect(toParOn({ score: 40, holes: 9, toPar: 4, parHoles: 9 })).toBe("+4");
  expect(toParOn({ score: 40, holes: 9, toPar: 1, parHoles: 3 })).toBe("+1 on 3");
  expect(toParOn({ score: 40, holes: 9, toPar: null, parHoles: 0 })).toBeNull();
  expect([holesText(1), holesText(6)]).toEqual(["1 hole", "6 holes"]);
});

test("the lowest index has the shortest bar", () => {
  expect(barHeights([14, 12, 13])).toEqual([54, 24, 39]);
  expect(barHeights([12, 12])).toEqual([24, 24]);
});
