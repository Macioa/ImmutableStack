/**
 * Every folder the test run uses. All of them are inside test/, so a run changes nothing else.
 * The commands keep their cache and settings in the home folder, so the run has its own home.
 *
 * @module test/lib/paths
 * @example
 * ```js
 * import { PROJECT_DIR, OUTPUT_DIR } from "./paths.mjs";
 * ```
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TEST_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_DIR = resolve(TEST_DIR, "..");
const OUTPUT_DIR = join(TEST_DIR, "output");
const SHOTS_DIR = join(OUTPUT_DIR, "screenshots");
const LOGS_DIR = join(OUTPUT_DIR, "logs");
const WORK_DIR = join(TEST_DIR, ".work");
const HOME_DIR = join(WORK_DIR, "home");
const CACHE_DIR = join(HOME_DIR, ".immutable_dep_cache");
const BUNDLE_DIR = join(WORK_DIR, "bundle");
const TOOL_DIR = join(WORK_DIR, "tool");
const BROWSERS_DIR = join(WORK_DIR, "browsers");
const APP = "sample";
const PROJECT_DIR = join(WORK_DIR, `${APP}_umbrella`);

export {
  TEST_DIR,
  REPO_DIR,
  OUTPUT_DIR,
  SHOTS_DIR,
  LOGS_DIR,
  WORK_DIR,
  HOME_DIR,
  CACHE_DIR,
  BUNDLE_DIR,
  TOOL_DIR,
  BROWSERS_DIR,
  APP,
  PROJECT_DIR,
};
