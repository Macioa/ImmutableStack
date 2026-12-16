/**
 * Turns existing code into a string literal template for a generator: escapes backslashes and
 * replaces the entity's and app's names with template placeholders, then logs the result.
 * Use "null" as the entity name when the code is not entity specific (files created by init).
 * Run from the umbrella root.
 *
 * Usage: immutable -gentemplate <entity_name> <file_path>
 *
 * @module commands/immutable_gen_template
 * @example
 * ```sh
 * immutable -gentemplate post apps/my_app/lib/my_app/posts.ex
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { run_gen_template } from "@/composite/gen_template/command";

setLogLevel(5);

// Args: the entity name and file path
const args = process.argv.slice(2);

const main = async () => {
  if (args.length < 2) {
    console.error("Please provide an entity name and filepath as arguments.");
    process.exit(1);
  }
  return run_gen_template(args);
};

main().catch(exitOnError);
