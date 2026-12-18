import { FIX_LOG_CAP, fixLog, fixLogFile, stopFixLog } from "./fixLog";

// mockFiles by name: their text, and a way to make the next write fail or wait
const mockFiles = new Map<string, string>();
let mockFailNext = false;
let mockHold: Promise<void> | undefined;
let mockExistsChecks = 0;
jest.mock("expo-file-system", () => ({
  Paths: { document: "documents" },
  File: class {
    name: string;
    constructor(_dir: string, name: string) {
      this.name = name;
    }
    get exists() {
      mockExistsChecks++;
      return mockFiles.has(this.name);
    }
    get size() {
      return mockFiles.get(this.name)?.length ?? 0;
    }
    create() {
      mockFiles.set(this.name, "");
    }
    async write(text: string, opts?: { append?: boolean }) {
      if (mockHold) await mockHold;
      if (mockFailNext) {
        mockFailNext = false;
        throw new Error("disk full");
      }
      mockFiles.set(this.name, (opts?.append ? mockFiles.get(this.name)! : "") + text);
    }
  },
}));

const lines = (id: string) =>
  mockFiles
    .get(`fix-log-${id}.jsonl`)!
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l).n);

test("lines land in call order, even when appended before the first write ends", async () => {
  let release!: () => void;
  mockHold = new Promise((r) => (release = r));
  const a = fixLog("order");
  const b = fixLog("order"); // a second screen's appender shares the queue
  const writes = [a({ n: 1 }), b({ n: 2 }), a({ n: 3 })];
  release();
  mockHold = undefined;
  await Promise.all(writes);
  expect(lines("order")).toEqual([1, 2, 3]);
});

test("a failed write rejects but the next one still lands", async () => {
  const log = fixLog("fail");
  await log({ n: 1 });
  mockFailNext = true;
  await expect(log({ n: 2 })).rejects.toThrow("disk full");
  await log({ n: 3 });
  expect(lines("fail")).toEqual([1, 3]);
});

test("stopFixLog waits for a write in flight and drops the rest, so a deleted round's log stays gone", async () => {
  let release!: () => void;
  mockHold = new Promise((r) => (release = r));
  const log = fixLog("stop");
  const inFlight = log({ n: 1 });
  await new Promise((r) => setImmediate(r)); // let it reach the held write
  const queued = log({ n: 2 });
  let stopped = false;
  const stop = stopFixLog("stop").then(() => (stopped = true));
  await new Promise((r) => setImmediate(r));
  expect(stopped).toBe(false);
  release();
  mockHold = undefined;
  await Promise.all([inFlight, queued, stop]);
  await log({ n: 3 });
  expect(lines("stop")).toEqual([1]);
});

test("the file is checked once per round, not on every fix", async () => {
  const log = fixLog("once");
  mockExistsChecks = 0;
  for (let n = 0; n < 5; n++) await log({ n });
  expect(mockExistsChecks).toBe(1);
});

test("past the cap a write rejects and the log keeps what it has, counting what was there before", async () => {
  // a line {"n":1} plus newline is 8 bytes
  mockFiles.set("fix-log-full.jsonl", "x".repeat(FIX_LOG_CAP - 7));
  await expect(fixLog("full")({ n: 1 })).rejects.toThrow("full");
  expect(mockFiles.get("fix-log-full.jsonl")!.length).toBe(FIX_LOG_CAP - 7);
  mockFiles.set("fix-log-room.jsonl", "x".repeat(FIX_LOG_CAP - 8));
  await fixLog("room")({ n: 1 });
  expect(mockFiles.get("fix-log-room.jsonl")!.length).toBe(FIX_LOG_CAP);
});

test("writes made this run count toward the cap", async () => {
  mockFiles.set("fix-log-fills.jsonl", "x".repeat(FIX_LOG_CAP - 16)); // room for two 8-byte lines
  const log = fixLog("fills");
  await log({ n: 1 });
  await log({ n: 2 });
  await expect(log({ n: 3 })).rejects.toThrow("full");
  expect(mockFiles.get("fix-log-fills.jsonl")!.length).toBe(FIX_LOG_CAP);
});

test("an id that isn't one of ours can't name a file", async () => {
  expect(() => fixLogFile("../round")).toThrow("Not a round id");
  await expect(fixLog("a/b")({ n: 1 })).rejects.toThrow("Not a round id");
  expect([...mockFiles.keys()].some((k) => k.includes("/"))).toBe(false);
  expect(() => fixLogFile("0b6c1c2e-9f2a-4c1e-8d3b-1a2b3c4d5e6f")).not.toThrow();
});
