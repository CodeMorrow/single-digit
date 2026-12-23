import { router } from "expo-router";

// Where a finished round lands: the scorecard, with only Play under it.
export function showScorecard(id: string) {
  router.dismissTo("/");
  router.push({ pathname: "/scorecard/[id]", params: { id } });
}
