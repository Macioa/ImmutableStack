/**
 * Creates .genfile_<name>.ts in the current dir: the entity's type declarations and the
 * generator config to customize, then run with immutable -gen. When the genfile already exists,
 * copies its ImmutableGlobal fields into every empty type instead. Run from the umbrella root.
 *
 * Usage: immutable -genfile <name> [-quick]
 *
 * @module commands/immutable_genfile
 * @example
 * ```sh
 * immutable -genfile post
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg } from "@/utils/command";
import { run_genfile } from "@/composite/genfile/command";

const USAGE = ["Please provide a name as an argument."];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [genName] = positionalArgs(argv);

const main = async () => run_genfile(requireArg(genName, USAGE), { quick });

main().catch(exitOnError);
