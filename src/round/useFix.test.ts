import { AppState } from "react-native";
import * as Location from "expo-location";
import { getFixState, subscribe as realSubscribe } from "./useFix";

jest.mock("expo-location", () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));

const remove = jest.fn();
let onFix: (l: unknown) => void;
const flush = () => new Promise((r) => setImmediate(r));
// every subscription is undone after each test, even a failed one, so the 1 s clock never keeps jest running
const offs: (() => void)[] = [];
const subscribe = (l: () => void) => {
  const off = realSubscribe(l);
  offs.push(off);
  return off;
};
afterEach(() => offs.splice(0).forEach((off) => off()));

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  jest.spyOn(AppState, "addEventListener").mockReturnValue({ remove: jest.fn() } as never);
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true, ios: { accuracy: "full" } } as never);
  jest.mocked(Location.watchPositionAsync).mockImplementation(async (_o, cb) => {
    onFix = cb as never;
    return { remove };
  });
});

test("two screens share one GPS watch; it stops when the last one leaves", async () => {
  const a = jest.fn();
  const b = jest.fn();
  const offA = subscribe(a);
  const offB = subscribe(b);
  await flush();
  expect(Location.watchPositionAsync).toHaveBeenCalledTimes(1);

  onFix({ coords: { longitude: -84, latitude: 34, accuracy: 5 }, timestamp: 1000 });
  expect(getFixState().fix).toEqual({ at: [-84, 34], accuracyM: 5, time: 1000 });
  expect(a).toHaveBeenCalled();
  expect(b).toHaveBeenCalled();

  offB();
  expect(remove).not.toHaveBeenCalled();
  offA();
  expect(remove).toHaveBeenCalledTimes(1);
});

test("a new start forgets the last round's fix", async () => {
  const off = subscribe(jest.fn());
  await flush();
  onFix({ coords: { longitude: -84, latitude: 34, accuracy: 5 }, timestamp: 1000 });
  off();
  expect(getFixState().fix).toBeNull();
  subscribe(jest.fn());
  await flush();
  expect(Location.watchPositionAsync).toHaveBeenCalledTimes(2);
});

test("the 1 s clock ticks while someone listens and stops with the last one", () => {
  jest.useFakeTimers();
  try {
    const l = jest.fn();
    const off = subscribe(l);
    const t0 = getFixState().now;
    jest.advanceTimersByTime(1000);
    expect(getFixState().now).toBeGreaterThan(t0);
    off();
    l.mockClear();
    jest.advanceTimersByTime(3000);
    expect(l).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test("going to the background stops the watch; coming back starts it again", async () => {
  subscribe(jest.fn());
  await flush();
  const onChange = jest.mocked(AppState.addEventListener).mock.calls[0][1] as (s: string) => void;
  onChange("background");
  expect(remove).toHaveBeenCalledTimes(1);
  onChange("active");
  await flush();
  expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(2);
  expect(Location.watchPositionAsync).toHaveBeenCalledTimes(2);
});
