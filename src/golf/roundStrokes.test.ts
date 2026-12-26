import { holePoints, holeStrokesText, netTotals, roundStrokes, roundStrokesText, strokeDots, handicapSummary, roundDifferential, indexTrend } from "./roundStrokes";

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

test("a differential needs a rated tee and 18 scored holes, and caps each hole", () => {
  const pars = Array(18).fill(4);
  const snapshot = {
    handicap_index: 18,
    rating: 72,
    slope: 113,
    pars: JSON.stringify(pars),
    stroke_indexes: JSON.stringify(pars.map((_, i) => i + 1)),
  };
  // 18 strokes, so one a hole: a 12 counts as 4 + 2 + 1 = 7
  const card = pars.map((par, i) => ({ par, score: i === 0 ? 12 : 5 }));
  expect(roundDifferential(snapshot, card)).toBe(20);
  // 9 strokes, so hole 18 (index 18) gets none: a 12 there counts as 4 + 2 = 6
  const last = pars.map((par, i) => ({ par, score: i === 17 ? 12 : 5 }));
  expect(roundDifferential({ ...snapshot, handicap_index: 9 }, last)).toBe(19);
  // before there is an index the cap is par + 5
  expect(roundDifferential({ ...snapshot, handicap_index: null }, card)).toBe(22);
  // with an index, the par + 5 cap is not allowed: stroke indexes that don't work out mean no differential
  expect(roundDifferential({ ...snapshot, stroke_indexes: null }, card)).toBeNull();
  expect(roundDifferential({ ...snapshot, stroke_indexes: JSON.stringify(pars.map(() => 1)) }, card)).toBeNull();
  expect(roundDifferential({ ...snapshot, handicap_index: 0, stroke_indexes: null }, card)).toBeNull();
  // without an index they don't matter
  expect(roundDifferential({ ...snapshot, handicap_index: null, stroke_indexes: null }, card)).toBe(22);
  expect(roundDifferential({ ...snapshot, rating: null }, card)).toBeNull();
  expect(roundDifferential({ ...snapshot, slope: null }, card)).toBeNull();
  expect(roundDifferential(snapshot, card.slice(1))).toBeNull();
});

test("the summary skips rounds with no differential and marks the ones that count", () => {
  const rounds = [["a", 10], ["b", null], ["c", 0], ["d", 12]] as const;
  const summary = handicapSummary(rounds.map(([id, differential]) => ({ id, differential })));
  expect(summary).toEqual({ estimate: -2, used: 3, counting: new Set(["c"]) });
  expect(handicapSummary(Array.from({ length: 25 }, (_, i) => ({ id: String(i), differential: 10 }))).used).toBe(20);
  expect(handicapSummary([])).toEqual({ estimate: null, used: 0, counting: new Set() });
});

test("the index trend runs oldest to newest, ends on today's estimate and starts at the third round", () => {
  expect(indexTrend([10, 12])).toEqual([]);
  expect(indexTrend([8, 20, 20, 20])).toEqual([18, 7]);
  expect(indexTrend(Array(12).fill(15))).toHaveLength(8);
});
