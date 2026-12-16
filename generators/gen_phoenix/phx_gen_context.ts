/**
 * Runs mix phx.gen.context for a generator.
 *
 * @module generators/gen_phoenix/phx_gen_context
 * @example
 * ```ts
 * import { gen_context } from "@/generators/gen_phoenix/phx_gen_context";
 * await gen_context(generator, source);
 * ```
 */
import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { mainMigrationDirFlag } from "@/utils/db_names";

const gen_context = async (generator: any, source: any) => {
  const gen = generator.generate,
    command =
      `mix phx.gen.context ${gen.context} ${gen.schema}` +
      Object.keys(source)
        .map((k) => ` ${k}:${source[k]}`)
        .join("") +
      mainMigrationDirFlag(generator.AppData) +
      " --no-prompts";

  log({ level: 2, color: "BLUE" }, `Generating Phoenix Context: ${gen.context}`);
  return execute({ command, dir: generator.AppData.WebDir }, "gen_context");
};

export { gen_context };
