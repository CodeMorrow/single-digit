// Fix log: the field-test record. One JSON object per line, one file per round,
// in the app's documents folder; the Round screen shares it from there.
import { File, Paths } from "expo-file-system";

/** Throws unless roundId looks like an id we made, so a route param can't name another file. */
export function fixLogFile(roundId: string): File {
  if (!/^[\w-]+$/.test(roundId)) throw new Error(`Not a round id: ${roundId}`);
  return new File(Paths.document, `fix-log-${roundId}.jsonl`);
}

// shortcut: 20 MB per round (a 5 h round at 1 Hz is about 8 MB); raise it if field tests run longer.
export const FIX_LOG_CAP = 20_000_000;

// One write queue per round, shared by every screen's appender, so stopFixLog can wait for all of them.
const queues = new Map<string, Promise<void>>();
const stopped = new Set<string>();
// bytes in each round's log, read from the file on the first write of this app run
const sizes = new Map<string, number>();

/**
 * Returns an append function that writes lines in order; a failed write rejects but doesn't stop later ones.
 * Past FIX_LOG_CAP a write rejects instead, and the log keeps what it has.
 */
export function fixLog(roundId: string): (entry: object) => Promise<void> {
  return (entry) => {
    const run = (queues.get(roundId) ?? Promise.resolve()).then(async () => {
      if (stopped.has(roundId)) return;
      const file = fixLogFile(roundId);
      const line = JSON.stringify(entry) + "\n";
      const bytes = new TextEncoder().encode(line).length;
      let size = sizes.get(roundId);
      if (size === undefined) {
        if (!file.exists) file.create();
        size = file.size;
      }
      if (size + bytes > FIX_LOG_CAP) throw new Error("The GPS track is full (20 MB).");
      await file.write(line, { append: true });
      sizes.set(roundId, size + bytes);
    });
    queues.set(roundId, run.catch(() => {}));
    return run;
  };
}

/** Ends a round's log for good: this waits for a write already in flight; queued and later appends do nothing. */
export async function stopFixLog(roundId: string): Promise<void> {
  stopped.add(roundId);
  await queues.get(roundId);
}
