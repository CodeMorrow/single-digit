// A handicap index as typed and shown. A plus handicap is written "+2.1" and stored as -2.1.

/** null = left empty; undefined = not an index ("-2.1" too: a plus handicap is typed with +). */
export function parseIndex(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = /^(\+?)(\d{1,2}(?:[.,]\d?)?)$/.exec(trimmed);
  if (!match) return undefined;
  const value = Number(match[2].replace(",", "."));
  return match[1] && value ? -value : value;
}

export const indexText = (index: number) => (index < 0 ? `+${(-index).toFixed(1)}` : index.toFixed(1));
