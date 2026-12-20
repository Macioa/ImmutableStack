/**
 * Builds this checkout's immutable commands into test/.work/tool, so the run tests this code.
 *
 * @module test/lib/tool
 * @example
 * ```js
 * import { buildTool, immutable } from "./tool.mjs";
 * await buildTool();
 * await immutable("add_queue", ["jobs"], { cwd: PROJECT_DIR, log: "add_queue" });
 * ```
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { run } from "./exec.mjs";
import { REPO_DIR, TEST_DIR, TOOL_DIR } from "./paths.mjs";

const BUILD_SCRIPT = /^esbuild (commands\/immutable_(\w+)\.ts) .*--outfile=\.build\/(\S+)\.js/;

/** Each command's source and built name, from the repo's own b_* build scripts */
const buildScripts = () => {
  const { scripts } = JSON.parse(readFileSync(join(REPO_DIR, "package.json"), "utf8"));
  return Object.values(scripts)
    .map((script) => script.match(BUILD_SCRIPT))
    .filter(Boolean)
    .map(([, source, command, out]) => ({ source, command, out }));
};

const buildTool = async () => {
  const commands = buildScripts();
  rmSync(TOOL_DIR, { recursive: true, force: true });
  await build({
    entryPoints: commands.map(({ source, out }) => ({ in: join(REPO_DIR, source), out })),
    bundle: true,
    platform: "node",
    outdir: TOOL_DIR,
    loader: { ".webp": "binary", ".png": "binary", ".br": "binary" },
    tsconfig: join(REPO_DIR, "tsconfig.json"),
    nodePaths: [join(TEST_DIR, "node_modules")],
    logLevel: "error",
  });
  writeFileSync(join(TOOL_DIR, "package.json"), '{ "type": "commonjs" }\n');
  cpSync(join(REPO_DIR, "known_good"), join(TOOL_DIR, "known_good"), { recursive: true });
  cpSync(join(REPO_DIR, "scripts"), TOOL_DIR, { recursive: true });
  return `${commands.length} commands built from this checkout`;
};

const builtFile = (command) =>
  join(TOOL_DIR, `${buildScripts().find((script) => script.command === command).out}.js`);

const immutable = (command, args, options) =>
  run(process.execPath, [builtFile(command), ...args], { shell: false, ...options });

export { buildTool, immutable };
