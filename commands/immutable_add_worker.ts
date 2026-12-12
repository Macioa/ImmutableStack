/**
 * Adds a worker app to the umbrella project. With -queue it works that existing queue; without it
 * the worker gets its own queue named after it. Runs mix deps.get afterwards. Run from the
 * umbrella root.
 *
 * With -process_on lambda|cloud_run -env <env> it also writes where the queue's workers run in that
 * env (config :imm_queue, process_on: in config/<env>/config.exs). On a worker
 * that already exists it changes only that.
 *
 * Usage: immutable -add_worker <worker_name> [-queue <queue_name>] [-process_on lambda|cloud_run -env <env>] [-quick]
 *
 * @module commands/immutable_add_worker
 * @example
 * ```sh
 * immutable -add_worker send_email -queue emails
 * immutable -add_worker resize_image
 * immutable -add_worker order -queue orders -process_on lambda -env prod
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg, requireUmbrella, toSnakeName } from "@/utils/command";
import { run_add_worker, exit_if_bad_process_on } from "@/composite/add_worker/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_worker <worker_name> [-queue <queue_name>] [-process_on lambda|cloud_run -env <env>] [-quick]",
  "Example: immutable -add_worker send_email -queue emails",
  "Example: immutable -add_worker resize_image",
  "Example: immutable -add_worker order -queue orders -process_on lambda -env prod",
];

// -queue <name>: the existing queue to work. Without it the worker gets its own queue
const queueArg = (argv: string[]) => {
  const index = argv.indexOf("-queue");
  return index < 0 ? undefined : toSnakeName(argv[index + 1]) || undefined;
};

// The positional args, minus -queue and its value
const withoutQueue = (args: string[]) =>
  args.filter((arg, index) => arg !== "-queue" && args[index - 1] !== "-queue");

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick, processOn, env } = parseFlags(argv),
  queue = queueArg(argv),
  [nameArg] = withoutQueue(positionalArgs(argv)).map(toSnakeName);

const main = async () => {
  const name = requireArg(nameArg, USAGE),
    _valid = exit_if_bad_process_on({ processOn, env }, USAGE),
    appData = await requireUmbrella();
  return run_add_worker(appData, name, { queue, quick, processOn, env });
};

main().catch(exitOnError);
