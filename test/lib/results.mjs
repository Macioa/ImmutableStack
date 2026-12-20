/**
 * Keeps a run's results as data beside its report, for GitHub to show (lib/summary.mjs).
 * Results of the local suite are saved in test/results/local, which is committed.
 *
 * @module test/lib/results
 * @example
 * ```js
 * import { writeResults, saveLocalResults } from "./results.mjs";
 * writeResults({ title, checks, commands, setup, finished: true });
 * saveLocalResults();
 * ```
 */
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUTPUT_DIR, REPO_DIR, TEST_DIR } from "./paths.mjs";

const RESULTS_FILE = "results.json";
const LOCAL_RESULTS_DIR = join(TEST_DIR, "results", "local");

/** Saved results are public, so errors lose this computer's folder names and the long details */
const publicItem = ({ detail: _detail, error, ...item }) => ({
  ...item,
  ...(error ? { error: error.replaceAll(REPO_DIR, ".") } : {}),
});

const writeResults = ({ checks, setup, ...results }) =>
  writeFileSync(
    join(OUTPUT_DIR, RESULTS_FILE),
    `${JSON.stringify({ ...results, checks: checks.map(publicItem), setup: setup.map(publicItem) }, null, 2)}\n`,
  );

const saveLocalResults = () => {
  rmSync(LOCAL_RESULTS_DIR, { recursive: true, force: true });
  [RESULTS_FILE, "screenshots"].forEach((name) =>
    cpSync(join(OUTPUT_DIR, name), join(LOCAL_RESULTS_DIR, name), { recursive: true }),
  );
};

export { LOCAL_RESULTS_DIR, RESULTS_FILE, writeResults, saveLocalResults };
