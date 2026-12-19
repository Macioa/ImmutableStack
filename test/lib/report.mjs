/**
 * Writes report.html: what works, with screenshots, and how long each immutable command took.
 *
 * @module test/lib/report
 * @example
 * ```js
 * import { writeReport } from "./report.mjs";
 * writeReport({ setup, commands, checks, expected: CHECKS });
 * ```
 */
import { writeFileSync } from "node:fs";
import { arch, release } from "node:os";
import { join } from "node:path";
import { escapeHtml } from "./html.mjs";
import { OUTPUT_DIR } from "./paths.mjs";

const OS_NAMES = { win32: "Windows", darwin: "macOS", linux: "Linux" };

const NOT_TESTED = [
  ["Log streams", "need a Kafka server"],
  ["Queues shared by a cluster", "need three servers"],
  ["Postgres, time series and vector databases", "need a database server"],
  ["Infisical", "needs its own server; the test gives the app its keys directly"],
];

const duration = (seconds) =>
  seconds < 60
    ? `${seconds.toFixed(1)} s`
    : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;

const total = (items) => items.reduce((sum, { seconds }) => sum + seconds, 0);

const STYLE = `
:root { color-scheme: light dark; --line: light-dark(#d9dee5, #343b45); --muted: light-dark(#5c6673, #9aa5b3); --bad: light-dark(#b3261e, #ff8a80); --good: light-dark(#1a7f4b, #5fd39a); }
body { font: 16px/1.5 system-ui, sans-serif; max-width: 960px; margin: 0 auto; padding: 32px 20px 64px; }
h1 { margin: 0; font-size: 1.75rem; } h2 { margin: 40px 0 8px; font-size: 1.2rem; }
p, small { color: var(--muted); } .summary { font-size: 1.1rem; font-weight: 600; } .good { color: var(--good); } .bad { color: var(--bad); }
ul { list-style: none; margin: 0; padding: 0; } li, tr { border-top: 1px solid var(--line); }
li { display: flex; align-items: center; gap: 12px; padding: 10px 0; } li span { flex: 1; overflow-wrap: anywhere; }
li small { display: block; } input { width: 18px; height: 18px; accent-color: #1a7f4b; flex: none; }
img { display: block; width: 160px; height: 112px; object-fit: cover; object-position: top; border: 1px solid var(--line); border-radius: 6px; }
table { width: 100%; border-collapse: collapse; } td, th { padding: 8px 0; text-align: left; } td:last-child, th:last-child { text-align: right; white-space: nowrap; padding-left: 16px; font-variant-numeric: tabular-nums; }
code { font-size: .875rem; overflow-wrap: anywhere; } tfoot { font-weight: 600; }
@media (max-width: 560px) { img { width: 96px; height: 68px; } }`;

const checkbox = (passed, name) =>
  `<input type="checkbox" onclick="return false" aria-label="${escapeHtml(name)}"${passed ? " checked" : ""}>`;

const picture = ({ shot, name }) =>
  shot ? `<a href="${shot}"><img src="${shot}" alt="${escapeHtml(name)}" loading="lazy"></a>` : "";

const problem = ({ error }) => (error ? `<small class="bad">${escapeHtml(error)}</small>` : "");

const checkItem = (check) =>
  `<li>${checkbox(check.passed, check.name)}<span>${escapeHtml(check.name)}${problem(check)}</span>${picture(check)}</li>`;

const section = ([area, checks]) =>
  `<h2>${escapeHtml(area)}</h2><ul>${checks.map(checkItem).join("")}</ul>`;

const timeRow = (label, seconds) => `<tr><td>${label}</td><td>${duration(seconds)}</td></tr>`;

const commandTable = (commands) => `<h2>Time per immutable command</h2>
<table><thead><tr><th>Command</th><th>Time</th></tr></thead>
<tbody>${commands.map(({ command, seconds }) => timeRow(`<code>${escapeHtml(command)}</code>`, seconds)).join("")}</tbody>
<tfoot>${timeRow("Total", total(commands))}</tfoot></table>`;

const setupList = (setup) =>
  `<h2>Setup</h2><ul>${setup
    .map(
      ({ name, note, seconds, error }) =>
        `<li>${checkbox(!error, name)}<span>${escapeHtml(name)}<small>${escapeHtml(note || "")}</small>${problem({ error })}</span><small>${duration(seconds)}</small></li>`,
    )
    .join("")}</ul>`;

const notTested = () =>
  `<h2>Not tested</h2><p>These need more than one container.</p><ul>${NOT_TESTED.map(
    ([name, why]) => `<li><span>${name}<small>${why}</small></span></li>`,
  ).join("")}</ul>`;

/** Checks the run never reached are listed as not passed, so a short run cannot look complete */
const withUnreached = (expected, checks) =>
  expected.map(
    ({ area, name }) =>
      checks.find((check) => check.name === name) || {
        area,
        name,
        passed: false,
        error: "Not reached",
      },
  );

const summary = (passed, count) =>
  passed === count
    ? `<p class="summary good">All ${count} checks passed</p>`
    : `<p class="summary bad">${passed} of ${count} checks passed</p>`;

const writeReport = ({ setup, commands, checks, expected }) => {
  const all = withUnreached(expected, checks),
    passed = all.filter((check) => check.passed).length,
    areas = Object.entries(Object.groupBy(all, ({ area }) => area)),
    file = join(OUTPUT_DIR, "report.html"),
    os = `${OS_NAMES[process.platform] || process.platform} ${release()} (${arch()})`;
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Immutable Stack test report</title><style>${STYLE}</style></head><body>
<h1>Immutable Stack test report</h1><p>${new Date().toLocaleString("en-US")} on ${escapeHtml(os)}</p>
${summary(passed, all.length)}${areas.map(section).join("")}
${commandTable(commands)}${setupList(setup)}${notTested()}</body></html>\n`,
  );
  return { file, passed, count: all.length };
};

export { writeReport, duration };
