import { failText } from "./failText";
import { FetchError } from "./sources/fetchJson";

test("each failure kind says what to do; the server name fits the fetch", () => {
  expect(failText(new FetchError("offline", ""), "Search")).toBe("No internet. Search needs signal; try again when you have it.");
  expect(failText(new FetchError("timeout", ""), "Search")).toBe("The map server is busy. Try again in a minute.");
  expect(failText(new FetchError("busy", ""), "Getting heights", "heights server")).toBe("The heights server is busy. Try again in a minute.");
  expect(failText(new FetchError("http", ""), "Search")).toBe("The map server sent something unexpected. Try again later.");
  expect(failText(new Error("x"), "Getting heights")).toBe("Getting heights didn't work. Try again in a minute.");
});
