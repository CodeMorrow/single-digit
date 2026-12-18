// Plays-like from the cheat sheet: every 3 ft of rise adds a yard. Pure; no React Native imports.

export const FT_PER_YD_OF_RISE = 3;

/** Yards the rise adds, whole yards, rounded away from zero at .5 so uphill and downhill match; 0 ("level") under 1 yd. */
export function riseYd(riseFt: number): number {
  const add = riseFt / FT_PER_YD_OF_RISE;
  return Math.abs(add) < 1 ? 0 : Math.sign(add) * Math.round(Math.abs(add));
}

/** The plays-like number from the shown yards, so the card adds up: 150 and "+4 uphill" show 154. */
export function playsLikeYd(yd: number, riseFt: number): number {
  return yd + riseYd(riseFt);
}

/** The card's line: "+4 uphill", "−3 downhill" (a real minus sign), or "level". */
export function playsLikeText(riseFt: number): string {
  const add = riseYd(riseFt);
  return add === 0 ? 'level' : add > 0 ? `+${add} uphill` : `\u2212${-add} downhill`;
}
