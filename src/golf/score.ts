// Scoring math for one round. Holes are in play order; null means not scored or not known. Pure; no React Native imports.

export type Fairway = 'hit' | 'left' | 'right';
export type HoleScore = { par: number | null; score: number | null; putts?: number | null; fairway?: Fairway | null };

/** Circles are under par, squares over; `filled` is the ace and the triple or worse. */
export type Mark = { shape: 'circle' | 'square'; count: 1 | 2 | 3; filled: boolean };

/** Null for par, and whenever the par is unknown. */
export function scoreMark(score: number, par: number | null): Mark | null {
  if (par === null || score === par) return null;
  if (score === 1) return { shape: 'circle', count: 1, filled: true };
  if (score < par) return { shape: 'circle', count: Math.min(par - score, 3) as 1 | 2 | 3, filled: false };
  const over = score - par;
  return over >= 3 ? { shape: 'square', count: 1, filled: true } : { shape: 'square', count: over as 1 | 2, filled: false };
}

/** "Birdie", "Double bogey"; past a triple it's "+4". Null when the par is unknown. */
export function scoreName(score: number, par: number | null): string | null {
  if (par === null) return null;
  if (score === 1) return 'Hole-in-one';
  const d = score - par;
  if (d > 3) return `+${d}`;
  return ['Albatross', 'Eagle', 'Birdie', 'Par', 'Bogey', 'Double bogey', 'Triple bogey'][Math.max(d, -3) + 3];
}

/** Strokes over the scored holes; toPar covers only the `parHoles` with a known par, and is null when there are none. */
export type Total = { score: number; holes: number; toPar: number | null; parHoles: number };

function total(holes: HoleScore[]): Total {
  const t: Total = { score: 0, holes: 0, toPar: null, parHoles: 0 };
  for (const { score, par } of holes) {
    if (score === null) continue;
    t.score += score;
    t.holes += 1;
    if (par === null) continue;
    t.toPar = (t.toPar ?? 0) + score - par;
    t.parHoles += 1;
  }
  return t;
}

/** Out is holes 1–9 and in is 10–18; a 19th hole counts in the total only. */
export function totals(holes: HoleScore[]): { out: Total; in: Total; total: Total } {
  return { out: total(holes.slice(0, 9)), in: total(holes.slice(9, 18)), total: total(holes) };
}

/** Greens in regulation, out of the holes where it can be worked out (score, putts and par all known). */
export function greens(holes: HoleScore[]): { hit: number; of: number } {
  const known = holes.flatMap(({ score, par, putts }) =>
    score === null || par === null || putts == null ? [] : [score - putts <= par - 2],
  );
  return { hit: known.filter(Boolean).length, of: known.length };
}

/** Fairways hit, out of the scored holes where one was picked; par 3s never count. */
export function fairways(holes: HoleScore[]): { hit: number; of: number } {
  const picked = holes.filter((h) => h.score !== null && h.par !== 3 && h.fairway);
  return { hit: picked.filter((h) => h.fairway === 'hit').length, of: picked.length };
}

/** Putts, and how many scored holes they cover. */
export function putting(holes: HoleScore[]): { putts: number; holes: number } {
  const known = holes.flatMap((h) => (h.score === null || h.putts == null ? [] : [h.putts]));
  return { putts: known.reduce((a, b) => a + b, 0), holes: known.length };
}

/** The mean score to one decimal over full 18-hole rounds, as short ones would drag it down; null with none. */
export function averageScore(totals: Total[]): string | null {
  const full = totals.filter((t) => t.holes === 18);
  return full.length ? (full.reduce((a, t) => a + t.score, 0) / full.length).toFixed(1) : null;
}

/** "+9", "E", "−2". */
export const toParText = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${-n}`);

/** Par of all these holes; null when any is unknown, so a part sum never reads as the par. */
export function parOf(holes: HoleScore[]): number | null {
  return holes.reduce<number | null>((sum, { par }) => (sum === null || par === null ? null : sum + par), 0);
}
