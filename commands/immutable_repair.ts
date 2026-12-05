/**
 * Repairs code in a file with AI: rewrites the targets (REDUCER, SELECTOR, ...) or the whole
 * file, with the given context entities, then shows the git diff and how to revert it.
 *
 * Usage: immutable -repair <file> [entity] [-p prompt] [-t targets..] [-c context..] [-f contexttargets..] [-o options..]
 *
 * @module commands/immutable_repair
 * @example
 * ```sh
 * immutable -repair apps/my_app/lib/my_app/posts.ex
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { existsSync } from "fs";
import { resolve } from "@/utils/path";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { log, setLogLevel } from "@/utils/logger";
import { run_repair, ARGS } from "@/composite/repair/command";

setLogLevel(5);

process.argv.splice(2, 1);
// Args: yargs parses the file, entity and options
const argv = yargs(hideBin(process.argv))
  .command(
    "$0 <file> [entity]",
    "Repair the given entity in the file",
    (yargs) =>
      yargs
        .positional("file", {
          describe: "Target file",
          type: "string",
          coerce: (arg) => {
            const fullPath = resolve(arg);
            if (!existsSync(fullPath)) throw new Error(`File not found: ${fullPath}`);
            return fullPath;
          },
        })
        .positional("entity", {
          describe: "Target entity",
          type: "string",
        }),
    (argv) => {
      log({ level: 11 }, "Parsed Args", argv);
    },
  )
  .option("prompt", {
    alias: "p",
    type: "string",
    describe: "Prompt for the repair",
  })
  .option("targets", {
    alias: "t",
    type: "string",
    array: true,
    describe: "Target types (REDUCER SELECTOR ETC)",
  })
  .option("context", {
    alias: "c",
    type: "string",
    array: true,
    describe: "Context entities",
  })
  .option("contexttargets", {
    alias: "f",
    type: "string",
    array: true,
    describe: "Context targets (REDUCER SELECTOR ETC)",
  })
  .option("options", {
    alias: "o",
    type: "string",
    array: true,
    describe: "Misc options",
  })
  .strict()
  .parse() as unknown as ARGS;

const main = async () => run_repair(argv);

main().catch(exitOnError);
