import { FetchError } from "./sources/fetchJson";

/** What to tell the golfer when a fetch fails: what happened and what to do next. */
export function failText(e: unknown, what: string, server = "map server"): string {
  if (!(e instanceof FetchError)) return `${what} didn't work. Try again in a minute.`;
  if (e.kind === "offline") return `No internet. ${what} needs signal; try again when you have it.`;
  if (e.kind === "busy" || e.kind === "timeout") return `The ${server} is busy. Try again in a minute.`;
  return `The ${server} sent something unexpected. Try again later.`;
}
