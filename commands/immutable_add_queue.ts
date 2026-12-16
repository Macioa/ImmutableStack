/**
 * Adds a queue app to the umbrella project: a work queue (the default), a pub/sub topic or a log
 * stream. Runs mix deps.get afterwards; add a worker to it with -add_worker. Run from the
 * umbrella root.
 *
 * Usage: immutable -add_queue <queue_name> [-queue | -pubsub | -logstream] [-quick]
 *
 * @module commands/immutable_add_queue
 * @example
 * ```sh
 * immutable -add_queue emails
 * immutable -add_queue user_created -pubsub
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { QueueType } from "@/generators/add_queue";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg, requireUmbrella, toSnakeName } from "@/utils/command";
import { run_add_queue } from "@/composite/add_queue/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const TYPES: Record<string, QueueType> = {
  "-queue": "queue",
  "-pubsub": "pub_sub",
  "-logstream": "logstream",
};
const USAGE = [
  "Usage: immutable -add_queue <queue_name> [-queue | -pubsub | -logstream] [-quick]",
  "Example: immutable -add_queue emails",
  "Example: immutable -add_queue user_created -pubsub",
];

// The queue type flag given, -queue by default
const typeArg = (argv: string[]): QueueType =>
  argv.map((arg) => TYPES[arg]).find(Boolean) || "queue";

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [nameArg] = positionalArgs(argv)
    .filter((arg) => !(arg in TYPES))
    .map(toSnakeName),
  type = typeArg(argv);

const main = async () => {
  const name = requireArg(nameArg, USAGE),
    appData = await requireUmbrella();
  return run_add_queue(appData, { name, type, quick });
};

main().catch(exitOnError);
