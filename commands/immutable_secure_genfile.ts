/**
 * Creates .secure_genfile_<name>.ts in the current dir: the entity's secret fields and the
 * generator config (auth_tags required), then run with immutable -secure_gen. Run from the umbrella root.
 *
 * Usage: immutable -secure_genfile <name> [-quick]
 *
 * @module commands/immutable_secure_genfile
 * @example
 * ```sh
 * immutable -secure_genfile api_key
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg } from "@/utils/command";
import { run_secure_genfile } from "@/composite/secure_genfile/command";

const USAGE = ["Please provide a name as an argument."];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [genName] = positionalArgs(argv);

const main = async () => run_secure_genfile(requireArg(genName, USAGE), { quick });

main().catch(exitOnError);
