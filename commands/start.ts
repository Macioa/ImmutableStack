/**
 * Installs the core toolchain: stores the detected OS and shell in settings, then on macOS/Linux
 * installs the pinned mise, Erlang, Elixir, Node, Docker, pnpm, Hex and Phoenix; on Windows runs
 * start_windows.ps1. Run from any directory.
 *
 * Usage: immutable -install
 *
 * @module commands/start
 * @example
 * ```sh
 * immutable -install
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { run_start } from "@/composite/start/command";
setLogLevel(5);

const main = async () => run_start(__dirname);

main().catch(exitOnError);
