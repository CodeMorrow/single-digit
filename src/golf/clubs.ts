// The bag: starting numbers, shot distances from marks, each club's number and the suggestion. Pure.
import { distanceYd } from "../geo/geo";

export type ClubType = "wood" | "hybrid" | "iron" | "wedge" | "putter";
export type Swing = "full" | "chest" | "waist" | "knee";
export type Lie = "green" | "fairway" | "bunker" | "rough" | "recovery";

export type Club = {
  id: string;
  type: ClubType;
  name: string;
  /** As typed; a shot's distance includes the roll, whatever the name says. */
  carryYd: number;
  carrySetAt: string;
  chestYd: number | null;
  waistYd: number | null;
  kneeYd: number | null;
};

/** Where the ball lay before the shot. */
export type Mark = {
  id: string;
  roundId: string;
  holeIndex: number;
  clubId: string | null;
  swing: Swing;
  lat: number;
  lon: number;
  lie: Lie;
  markedAt: string;
};

/** A mark and how far the shot from it went; `yd` is null with no next mark on that hole. */
export type Shot = Mark & { yd: number | null };

const STARTING: [ClubType, string, number][] = [
  ["wood", "Driver", 235],
  ["wood", "3-wood", 215],
  ["hybrid", "4-hybrid", 195],
  ["iron", "5-iron", 180],
  ["iron", "6-iron", 170],
  ["iron", "7-iron", 158],
  ["iron", "8-iron", 147],
  ["iron", "9-iron", 135],
  ["wedge", "PW", 122],
  ["wedge", "52°", 105],
  ["wedge", "56°", 85],
];

/** The Add / edit a club screen's fields. `carry` is null until the yards are set; partials are as typed. */
export type ClubForm = { type: ClubType; name: string; carry: number | null; chest: string; waist: string; knee: string };

// where the yards start before they're touched. shortcut: a putter has no distance but the table needs one, so it's 1
const DEFAULT_YD: Record<ClubType, number> = { wood: 215, hybrid: 195, iron: 150, wedge: 90, putter: 1 };

export const formCarry = ({ type, carry }: ClubForm) => (type === "putter" ? DEFAULT_YD.putter : (carry ?? DEFAULT_YD[type]));

export const steppedCarry = (yd: number, by: number) => Math.min(450, Math.max(5, yd + by));

export function clubForm(club?: Club): ClubForm {
  return {
    type: club?.type ?? "iron",
    name: club?.name ?? "",
    carry: club && club.type !== "putter" ? club.carryYd : null,
    chest: String(club?.chestYd ?? ""),
    waist: String(club?.waistYd ?? ""),
    knee: String(club?.kneeYd ?? ""),
  };
}

/** What the form would save, or what's wrong with it. Only a wedge keeps partial swings. */
export function clubEntry(form: ClubForm) {
  const { type, name } = form;
  if (!name.trim()) return { problem: "Type the name on the club." };
  const [chestYd, waistYd, kneeYd] = [form.chest, form.waist, form.knee].map((t) => (type === "wedge" ? partialYd(t) : null));
  if (chestYd === undefined || waistYd === undefined || kneeYd === undefined) return { problem: "A partial swing is 1 to 450 yards, or empty." };
  return { entry: { type, name, carryYd: formCarry(form), chestYd, waistYd, kneeYd } };
}

/** What a typed partial-swing distance would save: null = none; undefined = not a distance. */
export function partialYd(text: string): number | null | undefined {
  const t = text.trim();
  if (!t) return null;
  return /^\d+$/.test(t) && +t >= 1 && +t <= 450 ? +t : undefined;
}

export const startingBag = (driveYd: number) =>
  STARTING.map(([type, name, yd]) => ({ type, name, carryYd: Math.round((driveYd * yd) / 235) }));

/** Every mark with its distance to the next one on the same hole of the same round, oldest first. */
export function shotDistances<M extends Mark>(marks: M[]): (M & Shot)[] {
  const next = new Map<string, M>();
  return [...marks]
    .sort((a, b) => b.markedAt.localeCompare(a.markedAt))
    .map((mark) => {
      const hole = `${mark.roundId} ${mark.holeIndex}`;
      const to = next.get(hole);
      next.set(hole, mark);
      return { ...mark, yd: to ? Math.round(distanceYd([mark.lon, mark.lat], [to.lon, to.lat])) : null };
    })
    .reverse();
}

export const SHOTS_TO_MEASURE = 5;

/** The value a share `q` of the way up the sorted list, between neighbours when it falls between two. */
function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)];
  return Math.round(low + (sorted[Math.ceil(at)] - low) * (at - Math.floor(at)));
}

/**
 * The club's number: the typed one until there are 5 shots that count, then their median. `mostLand` is the middle
 * half. Partial swings, sand, recovery, duffs under half the typed number and shots from before it was typed don't
 * count.
 */
export function clubNumber(club: Club, shots: Shot[]) {
  const counted = shots
    .flatMap((s) =>
      s.clubId === club.id &&
      s.swing === "full" &&
      s.yd !== null &&
      s.yd >= club.carryYd / 2 &&
      s.lie !== "bunker" &&
      s.lie !== "recovery" &&
      s.markedAt >= club.carrySetAt
        ? [s.yd]
        : [],
    )
    .sort((a, b) => a - b);
  const n = counted.length;
  const measured = n >= SHOTS_TO_MEASURE;
  return {
    yd: measured ? quantile(counted, 0.5) : club.carryYd,
    mostLand: measured ? ([quantile(counted, 0.25), quantile(counted, 0.75)] as const) : null,
    shots: n,
    trust: !measured ? "low data" : n < 15 ? "low" : n < 30 ? "moderate" : "high",
  };
}

export const PARTIALS_INSIDE_YD = 100;

/**
 * The club (and swing) nearest the yards to play; a tie goes to the longer one. Partial swings count inside 100 yd.
 * Null with no club to suggest; the putter never is. The caller suggests none on the green.
 */
export function suggestClub(clubs: Club[], shots: Shot[], targetYd: number) {
  const options = clubs.flatMap((club) => {
    if (club.type === "putter") return [];
    const swings: [Swing, number | null][] = [["full", clubNumber(club, shots).yd]];
    if (targetYd < PARTIALS_INSIDE_YD) swings.push(["chest", club.chestYd], ["waist", club.waistYd], ["knee", club.kneeYd]);
    return swings.flatMap(([swing, yd]) => (yd === null ? [] : [{ club, swing, yd }]));
  });
  options.sort((a, b) => Math.abs(a.yd - targetYd) - Math.abs(b.yd - targetYd) || b.yd - a.yd);
  return options[0] ?? null;
}
