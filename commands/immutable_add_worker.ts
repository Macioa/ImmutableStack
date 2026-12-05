/**
 * Adds a worker app to the umbrella project. With -queue it works that existing queue; without it
 * the worker gets its own queue named after it. Runs mix deps.get afterwards. Run from the
 * umbrella root.
 *
 * Usage: immutable -add_worker <worker_name> [-queue <queue_name>] [-quick]
 *
 * @module commands/immutable_add_worker
 * @example
 * ```sh
 * immutable -add_worker send_email -queue emails
 * immutable -add_worker resize_image
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg, requireUmbrella, toSnakeName } from "@/utils/command";
import { run_add_worker } from "@/composite/add_worker/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_worker <worker_name> [-queue <queue_name>] [-quick]",
  "Example: immutable -add_worker send_email -queue emails",
  "Example: immutable -add_worker resize_image",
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
  { quick } = parseFlags(argv),
  queue = queueArg(argv),
  [nameArg] = withoutQueue(positionalArgs(argv)).map(toSnakeName);

const main = async () => {
  const name = requireArg(nameArg, USAGE),
    appData = await requireUmbrella();
  return run_add_worker(appData, name, { queue, quick });
};

main().catch(exitOnError);
