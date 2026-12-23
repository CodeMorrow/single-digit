import { holePoints, holeStrokesText, netTotals, roundStrokes, roundStrokesText, strokeDots } from "./roundStrokes";

const pars = Array<number>(18).fill(4);
const indexes = Array.from({ length: 18 }, (_, i) => 18 - i);
const snapshot = {
  handicap_index: 8.4 as number | null,
  rating: 71.4 as number | null,
  slope: 128 as number | null,
  pars: JSON.stringify(pars) as string | null,
  stroke_indexes: JSON.stringify(indexes) as string | null,
};

test("strokes per hole follow the stroke indexes", () => {
  // 8.4 × 128 / 113 + (71.4 − 72) = 8.9 → 9
  const { handicap, strokes } = roundStrokes(snapshot);
  expect(handicap).toEqual(9);
  expect(strokes).toEqual(indexes.map((i) => (i <= 9 ? 1 : 0)));
});

test("no strokes when anything is missing, but the stroke indexes still show", () => {
  for (const gap of [
    { handicap_index: null },
    { rating: null },
    { slope: null },
    { pars: null },
    { pars: JSON.stringify(pars.slice(0, 9)) },
    { pars: JSON.stringify([null, ...pars.slice(1)]) },
    { stroke_indexes: JSON.stringify([1, ...indexes.slice(1)]) },
  ]) {
    const r = roundStrokes({ ...snapshot, ...gap });
    expect([gap, r.strokes, r.handicap]).toEqual([gap, null, null]);
  }
  expect(roundStrokes({ ...snapshot, handicap_index: null }).indexes).toEqual(indexes);
  expect(roundStrokes({ ...snapshot, stroke_indexes: null }).indexes).toEqual([]);
});

test("net and points cover only scored holes with strokes", () => {
  const card = [
    { par: 4, score: 5 },
    { par: 4, score: null },
    { par: 3, score: 3 },
    { par: 4, score: 4 },
  ];
  // the 4th hole is past the strokes, as a 19th would be
  expect(netTotals(card, [1, 1, 0])).toEqual({ net: 7, points: 4, holes: 2 });
  // a hole worth no points still counts toward net
  expect(netTotals([{ par: 4, score: 9 }, { par: 4, score: 4 }], [1, 0])).toEqual({ net: 12, points: 2, holes: 2 });
  expect(holePoints(card[0], 1)).toEqual(2);
  expect(holePoints(card[1], 1)).toEqual(null);
  expect(holePoints(card[3], undefined)).toEqual(null);
  expect(holePoints({ par: null, score: 4 }, 0)).toEqual(null);
});

test("wording for strokes, including a plus handicap", () => {
  expect([0, 1, 2, -1].map(holeStrokesText)).toEqual(["no stroke", "1 stroke", "2 strokes", "give back 1 stroke"]);
  expect([9, 1, 0, -2].map(roundStrokesText)).toEqual([
    "you got 9 strokes",
    "you got 1 stroke",
    "you got 0 strokes",
    "you gave back 2 strokes",
  ]);
  expect([0, 1, 2, -2].map(strokeDots)).toEqual(["", "•", "••", "++"]);
});
