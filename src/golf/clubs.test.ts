import { distanceYd } from "../geo/geo";
import { type Club, clubNumber, clubEntry, clubForm, formCarry, type Mark, partialYd, steppedCarry, type Shot, shotDistances, startingBag, suggestClub } from "./clubs";

const club = (over: Partial<Club> = {}): Club => ({
  id: "7i",
  type: "iron",
  name: "7-iron",
  carryYd: 160,
  carrySetAt: "2027-05-01T00:00:00Z",
  chestYd: null,
  waistYd: null,
  kneeYd: null,
  ...over,
});

const mark = (over: Partial<Mark> = {}): Mark => ({
  id: "s",
  roundId: "r1",
  holeIndex: 0,
  clubId: "7i",
  swing: "full",
  lat: 41.3,
  lon: -96.1,
  lie: "fairway",
  markedAt: "2027-05-02T00:00:00Z",
  ...over,
});

const shots = (yds: (number | null)[], over: Partial<Mark> = {}): Shot[] => yds.map((yd) => ({ ...mark(over), yd }));

test("the starting bag scales the eleven clubs from the drive", () => {
  expect(startingBag(235).map((c) => c.carryYd)).toEqual([235, 215, 195, 180, 170, 158, 147, 135, 122, 105, 85]);
  expect(startingBag(200)[0]).toEqual({ type: "wood", name: "Driver", carryYd: 200 });
  expect(startingBag(200)[1].carryYd).toBe(183);
  expect(startingBag(200)[5]).toEqual({ type: "iron", name: "7-iron", carryYd: 134 });
});

test("a shot runs to the next mark on the same hole of the same round", () => {
  const a = mark({ markedAt: "1" });
  const b = mark({ markedAt: "3", lat: 41.301 });
  const otherHole = mark({ markedAt: "2", holeIndex: 1, lat: 41.4 });
  const otherRound = mark({ markedAt: "4", roundId: "r2", lat: 41.5 });
  const out = shotDistances([otherRound, b, a, otherHole]);
  expect(out.map((s) => s.markedAt)).toEqual(["1", "2", "3", "4"]);
  expect(out.map((s) => s.yd)).toEqual([Math.round(distanceYd([a.lon, a.lat], [b.lon, b.lat])), null, null, null]);
  expect(out[0].yd).toBe(122);
});

test("keeps the typed number until the fifth shot, then takes the median and middle half", () => {
  expect(clubNumber(club(), shots([150, 151, 152, 153, null]))).toEqual({
    yd: 160,
    mostLand: null,
    shots: 4,
    trust: "low data",
  });
  expect(clubNumber(club(), shots([170, 150, 152, 180, 151]))).toEqual({
    yd: 152,
    mostLand: [151, 170],
    shots: 5,
    trust: "low",
  });
  expect(clubNumber(club(), shots([150, 151, 152, 154, 155, 156])).yd).toBe(153);
});

test("quartiles between two shots are worked out and rounded", () => {
  const got = clubNumber(club(), shots([170, 150, 156, 152, 166, 160]));
  expect([got.yd, got.mostLand]).toEqual([158, [153, 165]]);
});

test.each<[number, string]>([
  [14, "low"],
  [15, "moderate"],
  [29, "moderate"],
  [30, "high"],
])("%i shots are %s", (n, trust) => expect(clubNumber(club(), shots(Array(n).fill(150))).trust).toBe(trust));

test("leaves out other clubs, partial swings, sand, recovery, duffs and shots from before the number was typed", () => {
  const counted = [
    ...shots([80, 150, 150, 150, 150]),
    ...shots([150], { markedAt: "2027-05-01T00:00:00Z" }),
  ];
  const out = [
    ...shots([79]),
    ...shots([150], { clubId: "8i" }),
    ...shots([150], { swing: "chest" }),
    ...shots([150], { lie: "bunker" }),
    ...shots([150], { lie: "recovery" }),
    ...shots([150], { markedAt: "2027-04-30T00:00:00Z" }),
  ];
  expect(clubNumber(club(), [...counted, ...out]).shots).toBe(6);
});

const wedge = club({ id: "56", type: "wedge", name: "56°", carryYd: 85, chestYd: 70, waistYd: 55, kneeYd: 35 });
const gap = club({ id: "52", type: "wedge", name: "52°", carryYd: 105 });
const putter = club({ id: "p", type: "putter", name: "Putter", carryYd: 40 });
const bag = [club(), gap, wedge, putter];
const pick = (yd: number, measured: Shot[] = []) => {
  const s = suggestClub(bag, measured, yd);
  return s && `${s.club.name} ${s.swing} ${s.yd}`;
};

test("suggests the nearest number, longer on a tie, with partial swings only inside 100", () => {
  expect(pick(150)).toBe("7-iron full 160");
  expect(pick(95)).toBe("52° full 105");
  expect(pick(72)).toBe("56° chest 70");
  expect(pick(56)).toBe("56° waist 55");
  expect(pick(38)).toBe("56° knee 35");
  expect(suggestClub([{ ...wedge, carryYd: 120, chestYd: 100 }], [], 100)?.swing).toBe("full");
  // a partial never typed is no option, however short the shot
  expect(suggestClub([{ ...wedge, chestYd: null, waistYd: null, kneeYd: null }], [], 10)?.swing).toBe("full");
  expect(suggestClub([{ ...wedge, carryYd: 120, chestYd: 100 }], [], 99)?.swing).toBe("chest");
  expect(suggestClub([wedge, gap], [], 95)?.club.id).toBe("52");
  expect(suggestClub([putter], [], 40)).toBeNull();
  expect(suggestClub([], [], 150)).toBeNull();
});

test("suggests by the measured number", () => {
  expect(pick(130)).toBe("52° full 105");
  expect(pick(130, shots(Array(5).fill(135)))).toBe("7-iron full 135");
});

test("a typed partial swing is empty, a whole number of yards up to 450, or refused", () => {
  expect(["", " ", "1", "55", "450"].map(partialYd)).toEqual([null, null, 1, 55, 450]);
  expect(["0", "451", "5.5", "-5", "x"].map(partialYd)).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test("the club form starts at the type's yards, a putter at 1, and steps within 5 to 450", () => {
  const form = clubForm();
  expect(formCarry(form)).toBe(150);
  expect(formCarry({ ...form, type: "wedge" })).toBe(90);
  expect(formCarry({ ...form, type: "putter", carry: 200 })).toBe(1);
  expect(formCarry(clubForm(club({ type: "putter", carryYd: 1 })))).toBe(1);
  expect([steppedCarry(448, 5), steppedCarry(7, -5), steppedCarry(150, 5)]).toEqual([450, 5, 155]);
});

test("the club form saves partials for a wedge only, and says what is wrong", () => {
  const form = { ...clubForm(), name: "56", chest: "55", waist: "", knee: "x" };
  expect(clubEntry({ ...form, type: "wedge", knee: "25" })).toEqual({
    entry: { type: "wedge", name: "56", carryYd: 90, chestYd: 55, waistYd: null, kneeYd: 25 },
  });
  expect(clubEntry(form)).toMatchObject({ entry: { chestYd: null, waistYd: null, kneeYd: null } });
  expect(clubEntry({ ...form, type: "wedge" })).toEqual({ problem: "A partial swing is 1 to 450 yards, or empty." });
  expect(clubEntry({ ...form, name: " " })).toEqual({ problem: "Type the name on the club." });
});
