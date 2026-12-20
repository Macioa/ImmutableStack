/**
 * Adds a GraphQL server <app>_graphql (imm_ql) over the schemas the given APIs use: the main web app
 * when none is named. Run it again to add APIs to the same server; its whitelist, blacklist and
 * access rules stay as they are. Run from the umbrella root.
 *
 * Usage: immutable -add_graphql [apis] [port] [-quick]
 *
 * @module commands/immutable_add_graphql
 * @example
 * ```sh
 * immutable -add_graphql
 * immutable -add_graphql web partner 4010
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireUmbrella } from "@/utils/command";
import { parse_graphql_args, run_add_graphql } from "@/composite/add_graphql/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_graphql [apis] [port] [-quick]",
  "Example: immutable -add_graphql                   # the schemas the main web app uses",
  "Example: immutable -add_graphql web partner 4010  # one server for two APIs, on port 4010",
];

const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  { apis, port } = parse_graphql_args(positionalArgs(argv), USAGE);

const main = async () => run_add_graphql(await requireUmbrella(), apis, { port, quick });

main().catch(exitOnError);
