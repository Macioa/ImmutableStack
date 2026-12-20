/**
 * Names the version of the code a run tested: a hash of every committed file except saved
 * results. Saving results does not change it, so GitHub can tell which results fit a pull request.
 *
 * @module test/lib/code
 * @example
 * ```js
 * import { codeVersion, isCommitted } from "./code.mjs";
 * if (isCommitted()) console.log(codeVersion());
 * ```
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { REPO_DIR } from "./paths.mjs";

const RESULTS = "test/results";

const git = (...args) =>
  execFileSync("git", args, { cwd: REPO_DIR, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const codeVersion = () => {
  const files = git("ls-tree", "-r", "HEAD")
    .split("\n")
    .filter((line) => !line.includes(`\t${RESULTS}/`));
  return createHash("sha256").update(files.join("\n")).digest("hex");
};

/** Whether git's files are unchanged on disk, so a run tests what codeVersion names */
const isCommitted = () =>
  !git("status", "--porcelain", "--untracked-files=no", "--", ".", `:!${RESULTS}`).trim();

export { codeVersion, isCommitted };
