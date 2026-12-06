/**
 * Runs mix phx.gen.json for a generator and injects its routes into the router.
 *
 * @module generators/gen_phoenix/phx_gen_json
 * @example
 * ```ts
 * import { gen_json } from "@/generators/gen_phoenix/phx_gen_json";
 * await gen_json(generator, source);
 * ```
 */
import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { mainMigrationDirFlag } from "@/utils/db_names";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { inject_router } from "@/injectors/gen_phoenix/inject_router";

const logJson = (rest: object, typeDict: any) => {
  log({ level: 8 }, `Generating JSON API for ${JSON.stringify(rest)}`);
  log({ level: 9 }, `TypeDict: ${JSON.stringify(typeDict)}`);
};

const handle_json = async (generator: ImmutableGenerator, typeDict: any): Promise<any> => {
  const { generate, ...rest } = generator,
    _logged = logJson(rest, typeDict),
    source = (typeDict.DatabaseTable || typeDict.ImmutableGlobal)["ex"];

  return (await Promise.all([gen_json(generator, source), inject_router(generator)])).flat();
};

const gen_json = async (generator: ImmutableGenerator, source: any) => {
  const gen = generator.generate,
    command =
      `mix phx.gen.json ${gen.context} ${gen.schema} ${gen.databaseTable}` +
      Object.keys(source)
        .map((k) => ` ${k}:${source[k]}`)
        .join("") +
      mainMigrationDirFlag(generator.AppData) +
      " --no-prompts";

  log({ level: 2, color: "BLUE" }, `Generating Phoenix API for ${gen.context}`);
  return execute({ command, dir: generator.AppData.WebDir }, "gen_json");
};

export { gen_json, handle_json };
