/**
 * Runs the installed `immutable` (or IMMUTABLE_BIN, or any bin given) in a directory, hands each output line to
 * onLine as it arrives (for progress notifications), and resolves with the exit code and the
 * last lines of output.
 *
 * @module mcp/run
 * @example
 * ```ts
 * import { runImmutable } from "./run";
 * const { code, tail } = await runImmutable(["-genfile", "post"], { cwd: "/path/my_app_umbrella" });
 * ```
 */
import { spawn } from "child_process";

type RunResult = { code: number; tail: string };
type RunOptions = {
  cwd?: string;
  onLine?: (line: string) => void;
  tailLines?: number;
  bin?: string;
};

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

const immutableBin = () => process.env.IMMUTABLE_BIN || "immutable";

const cleanLines = (chunk: Buffer) =>
  chunk
    .toString()
    .replace(ANSI, "")
    .split(/\r?\n/)
    .filter((line) => line.trim());

const runImmutable = (
  argv: string[],
  { cwd, onLine = () => {}, tailLines = 200, bin = immutableBin() }: RunOptions = {},
) =>
  new Promise<RunResult>((resolve) => {
    const lines: string[] = [],
      child = spawn(bin, argv, {
        cwd,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      }),
      collect = (chunk: Buffer) =>
        cleanLines(chunk).forEach((line) => (lines.push(line), onLine(line))),
      done = (code: number) => resolve({ code, tail: lines.slice(-tailLines).join("\n") });
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (error) => (lines.push(`${bin}: ${error.message}`), done(127)));
    child.on("close", (code) => done(code ?? 1));
  });

export { immutableBin, runImmutable };
export type { RunResult };
