/**
 * Runs a git command for the MCP `git` tool. It always runs from the project home: the umbrella
 * root found by walking up from cwd (the folder with `apps/` and `mix.exs`), or cwd itself when
 * there is no umbrella above it. When the Immutable `gitDom` setting is set it runs `immgit`,
 * which sends each app's changes to the app's own repo; otherwise plain `git`.
 *
 * @module mcp/git
 * @example
 * ```ts
 * import { runGit } from "./git";
 * await runGit(["commit", "-am", "add todos"], { cwd: "/path/todo_umbrella/apps/todo_web" });
 * ```
 */
import { existsSync } from "fs";
import { dirname, join, resolve } from "path";
import { runImmutable } from "./run";

type GitOptions = { cwd: string; onLine?: (line: string) => void };

const isUmbrella = (dir: string) =>
  existsSync(join(dir, "apps")) && existsSync(join(dir, "mix.exs"));

/** The nearest umbrella root at or above dir, or undefined at the filesystem root */
const umbrellaAbove = (dir: string): string | undefined => {
  if (isUmbrella(dir)) return dir;
  return dirname(dir) === dir ? undefined : umbrellaAbove(dirname(dir));
};

const projectHome = (cwd: string) => umbrellaAbove(resolve(cwd)) ?? resolve(cwd);

/** gitDom from `immutable -settings -get gitDom`, or "" when unset or false */
const gitDomain = async () => {
  const { tail } = await runImmutable(["-settings", "-get", "gitDom"]),
    match = tail.match(/result: \[ '([^']*)' \]/);
  return match && match[1] !== "false" ? match[1] : "";
};

const runGit = async (args: string[], { cwd, onLine }: GitOptions) => {
  const home = projectHome(cwd),
    bin = (await gitDomain()) ? "immgit" : "git",
    { code, tail } = await runImmutable(args, { cwd: home, onLine, bin });
  return { code, tail, home, bin };
};

export { projectHome, runGit };
