/**
 * Generates a Phoenix channel and its React client: the channel module, socket wiring, a demo
 * component, a channel case and tests. Run from the umbrella root.
 *
 * Usage: immutable -gen_channel <channel_name> [-quick]
 *
 * @module commands/immutable_gen_channel
 * @example
 * ```sh
 * immutable -gen_channel chat
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { AppData, getAppData } from "@/readers/get_app_data";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { getNamesFromSingularSnakeCase, Names } from "@/utils/string";
import { run_gen_channel } from "@/composite/gen_channel/command";

setLogLevel(5);
applyPinnedVersions(__dirname);

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [nameArg] = positionalArgs(argv);

const main = async () => {
  const name = getNamesFromSingularSnakeCase(nameArg) as Names,
    appdata = (await getAppData()) as AppData;
  if (!nameArg) {
    console.error("Please provide a channel name as an argument.");
    process.exit(1);
  }
  return run_gen_channel(name, appdata, { quick });
};

main().catch(exitOnError);
