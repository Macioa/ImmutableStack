#!/usr/bin/env node
/**
 * The steps .github/workflows/e2e.yml runs around the suites. Uses only Node's own modules.
 *
 * Usage: node test/ci.mjs <version | page | summary | local>
 * version prints the code's version, which names saved results.
 * page <folder> <file> writes the folder's report.html as one file with its pictures inside.
 * summary <folder> <address> prints each system's report. The folder holds one folder per system,
 * and their pictures are at the address.
 * local <address> prints the saved local results and gives the workflow their state: pending
 * until results for this version of the code are pushed.
 *
 * @module test/ci
 * @example
 * ```sh
 * node test/ci.mjs version
 * ```
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { codeVersion } from "./lib/code.mjs";
import { LOCAL_RESULTS_DIR, RESULTS_FILE } from "./lib/results.mjs";
import { hasPassed, headline, summarize } from "./lib/summary.mjs";

const HOW_TO_RUN = `### ⏳ Waiting for the local suite

Run it on this branch with everything committed, then push the results:

\`\`\`sh
node test/local.mjs
git add test/results
git commit -m "Local suite results"
git push
\`\`\``;

const say = (text) => process.stdout.write(`${text}\n`);

const hasResults = (dir) => existsSync(join(dir, RESULTS_FILE));

const readResults = (dir) => JSON.parse(readFileSync(join(dir, RESULTS_FILE), "utf8"));

const page = (dir, file) => {
  const html = readFileSync(join(dir, "report.html"), "utf8"),
    embed = (shot) => `data:image/webp;base64,${readFileSync(join(dir, shot)).toString("base64")}`;
  writeFileSync(file, html.replace(/screenshots\/\w+\.webp/g, embed));
};

const summary = (dir, address) =>
  readdirSync(dir)
    .filter((system) => hasResults(join(dir, system)))
    .map((system) =>
      summarize(readResults(join(dir, system)), { pictures: address && `${address}/${system}` }),
    )
    .forEach(say);

/** Results of other code don't count: they say nothing about this pull request */
const currentLocalResults = () => {
  const saved = hasResults(LOCAL_RESULTS_DIR) ? readResults(LOCAL_RESULTS_DIR) : {};
  return saved.code === codeVersion() ? saved : null;
};

const setOutputs = ({ state, description }) =>
  process.env.GITHUB_OUTPUT &&
  appendFileSync(process.env.GITHUB_OUTPUT, `state=${state}\ndescription=${description}\n`);

const local = (address) => {
  const results = currentLocalResults();
  setOutputs(
    results
      ? { state: hasPassed(results) ? "success" : "failure", description: headline(results) }
      : { state: "pending", description: "Run node test/local.mjs and push the results" },
  );
  say(results ? summarize(results, { pictures: address }) : HOW_TO_RUN);
};

const main = ([step, ...args]) => {
  switch (step) {
    case "version":
      return say(codeVersion());
    case "page":
      return page(...args);
    case "summary":
      return summary(...args);
    case "local":
      return local(...args);
    default:
      throw new Error("Usage: node test/ci.mjs <version | page | summary | local>");
  }
};

main(process.argv.slice(2));
