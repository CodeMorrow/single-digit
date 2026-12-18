// Fix log: the field-test record. One JSON object per line, one file per round,
// in the app's documents folder; the Round screen shares it from there.
import { File, Paths } from "expo-file-system";

export const fixLogFile = (roundId: string) => new File(Paths.document, `fix-log-${roundId}.jsonl`);

// One write queue per round, shared by every screen's appender, so stopFixLog can wait for all of them.
const queues = new Map<string, Promise<void>>();
const stopped = new Set<string>();

/** Returns an append function that writes lines in order; a failed write rejects but doesn't stop later ones. */
export function fixLog(roundId: string): (entry: object) => Promise<void> {
  const file = fixLogFile(roundId);
  return (entry) => {
    const run = (queues.get(roundId) ?? Promise.resolve()).then(async () => {
      if (stopped.has(roundId)) return;
      if (!file.exists) file.create();
      await file.write(JSON.stringify(entry) + "\n", { append: true });
    });
    queues.set(roundId, run.catch(() => {}));
    return run;
  };
}

/** Ends a round's log for good: later appends do nothing, and this waits for writes already queued. */
export async function stopFixLog(roundId: string): Promise<void> {
  stopped.add(roundId);
  await queues.get(roundId);
}
