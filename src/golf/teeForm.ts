// The tee set screen's typed fields: prefill, what would be saved, and what's wrong with the stroke indexes. Pure.
import type { TeeSet, TeeSetEntry } from "../data/teeSets";
import { validStrokeIndexes } from "./whs";

/** `pars` and `indexes` have one slot per course hole, in play order; "" = not typed. */
export type TeeForm = { colour: string | null; rating: string; slope: string; yards: string; pars: string[]; indexes: string[] };

type MapHole = { par?: number; strokeIndex?: number };

const text = (n: number | null | undefined) => (n == null ? "" : String(n));
// a map tag outside what can be saved would block Save on a value the golfer never typed
const tag = (n: number | undefined, min: number, max: number) => (n !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : undefined);

/** Editing shows `tee` as saved. A new tee set starts from the course's last saved one, then the map. */
export function teeForm(holes: MapHole[], tees: TeeSet[], tee?: TeeSet): TeeForm {
  const last = tees.reduce<TeeSet | undefined>((a, b) => (a && a.updated_at >= b.updated_at ? a : b), undefined);
  return {
    colour: tee?.colour ?? null,
    rating: text(tee?.rating),
    slope: text(tee?.slope),
    yards: text(tee?.yards),
    pars: holes.map((h, i) => text(tee ? tee.pars[i] : (last?.pars[i] ?? tag(h.par, 3, 6)))),
    indexes: holes.map((h, i) => text(tee ? tee.strokeIndexes[i] : (last?.strokeIndexes[i] ?? tag(h.strokeIndex, 1, 99)))),
  };
}

/** "" = null; NaN = not a number in this range. */
function num(typed: string, min: number, max: number, decimals = false): number | null {
  const t = typed.trim().replace(",", ".");
  if (!t) return null;
  const n = (decimals ? /^\d+(\.\d?)?$/ : /^\d+$/).test(t) ? Number(t) : NaN;
  return n >= min && n <= max ? n : NaN;
}

export const typedNumber = (typed: string) => num(typed, 1, 99);

/** What Save would write, or the first thing to fix. */
export function teeEntry(form: TeeForm, holeNumbers: number[]): { entry: TeeSetEntry } | { problem: string } {
  const { colour } = form;
  if (!colour) return { problem: "Pick a tee color." };
  const rating = num(form.rating, 20, 90, true);
  if (Number.isNaN(rating)) return { problem: "Rating is a number like 67.8, from 20 to 90." };
  const slope = num(form.slope, 55, 155);
  if (Number.isNaN(slope)) return { problem: "Slope is a whole number from 55 to 155." };
  const yards = num(form.yards, 1, 9999);
  if (yards === null || Number.isNaN(yards)) return { problem: "Type the total yards from the scorecard." };
  const pars = form.pars.map((p) => num(p, 3, 6));
  const par = pars.findIndex(Number.isNaN);
  if (par >= 0) return { problem: `Par on hole ${holeNumbers[par]} is 3 to 6.` };
  const strokeIndexes = form.indexes.map(typedNumber);
  const si = strokeIndexes.findIndex(Number.isNaN);
  if (si >= 0) return { problem: `Index on hole ${holeNumbers[si]} is a whole number from 1 to 99.` };
  return { entry: { name: colour, colour, rating, slope, yards, pars, strokeIndexes } };
}

const and = (items: number[]) => `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** Why there's no net score with these indexes, and which slots to mark; null when they're fine. */
export function indexProblem(typed: string[], holeNumbers: number[]): { text: string; bad: number[] } | null {
  if (typed.length !== 18) return { text: "Net scores need an 18-hole card, so scores here stay gross.", bad: [] };
  const indexes = typed.map(typedNumber);
  if (validStrokeIndexes(indexes)) return null;
  const gross = "Scores stay gross until this is fixed.";
  const slots = (match: (n: number | null) => boolean) => indexes.flatMap((n, i) => (match(n) ? [i] : []));
  const off = slots((n) => n !== null && !(n >= 1 && n <= 18));
  if (off.length) return { text: `Index on hole ${holeNumbers[off[0]]} isn't 1 to 18. ${gross}`, bad: off };
  const twice = indexes.find((n, i) => n !== null && indexes.indexOf(n) !== i);
  if (twice != null) {
    const bad = slots((n) => n === twice);
    let missing = 1;
    while (indexes.includes(missing)) missing++;
    return { text: `Index ${twice} is on holes ${and(bad.map((i) => holeNumbers[i]))}, and ${missing} is missing. ${gross}`, bad };
  }
  return { text: "Every hole needs an index for net scores. Scores stay gross until then.", bad: [] };
}
