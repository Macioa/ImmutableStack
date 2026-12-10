/**
 * Generates a secure entity from a secure genfile (immutable -secure_genfile): encrypted Phoenix
 * storage, single-use vault tokens behind the required auth_tags, a vault origin app (iframe on its own
 * subdomain) and React components whose secret values never enter state, Redux, cookies or storage.
 * Run from the umbrella root, after immutable -add_auth.
 *
 * Usage: immutable -secure_gen <secure_genfile_path> [-quick]
 *
 * @module commands/immutable_secure_gen
 * @example
 * ```sh
 * immutable -secure_gen .secure_genfile_api_key.ts
 * ```
 */
import * as path from "path";
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg } from "@/utils/command";
import { run_secure_gen } from "@/composite/secure_gen/command";

setLogLevel(5);
applyPinnedVersions(__dirname);

const USAGE = ["Please provide the secure genfile path as an argument."];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [filePath] = positionalArgs(argv);

const main = async () => run_secure_gen(path.resolve(requireArg(filePath, USAGE)), { quick });

main().catch(exitOnError);
