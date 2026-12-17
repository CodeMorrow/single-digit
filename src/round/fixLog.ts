// Fix log: the field-test record (docs/architecture.md › Round). One JSON object per line, one file per round,
// in the app's documents folder; the Round screen shares it from there. Step 5 replays it through yards.ts.
import { File, Paths } from "expo-file-system";

export const fixLogFile = (roundId: string) => new File(Paths.document, `fix-log-${roundId}.jsonl`);

/** Returns an append function that writes lines in order; a failed write rejects but doesn't stop later ones. */
export function fixLog(roundId: string): (entry: object) => Promise<void> {
  const file = fixLogFile(roundId);
  let queue = Promise.resolve();
  return (entry) => {
    const run = queue.then(async () => {
      if (!file.exists) file.create();
      await file.write(JSON.stringify(entry) + "\n", { append: true });
    });
    queue = run.catch(() => {});
    return run;
  };
}
