/**
 * Runs mix phx.gen.schema for a generator unless the schema file already exists.
 *
 * @module generators/gen_phoenix/phx_gen_schema
 * @example
 * ```ts
 * import { gen_schema } from "@/generators/gen_phoenix/phx_gen_schema";
 * await gen_schema(generator, genTypes);
 * ```
 */
import { basename } from "path";
import { mainMigrationDirFlag } from "@/utils/db_names";
import { existsSync } from "fs";
import { GenTypes, ImmutableGenerator } from "@/commands/immutable_gen";
import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { join } from "@/utils/path";

// Phoenix's file name for a schema module: OrderItem -> order_item
const underscore = (schema: string) => schema.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

const schema_file = (schema: string, { LibDir, AppNameSnake }: ImmutableGenerator["AppData"]) =>
  join(LibDir, `lib/${AppNameSnake}/${underscore(schema)}.ex`);

const schema_exists = ({ generate, AppData }: ImmutableGenerator) => {
  const { schema } = generate;
  return existsSync(schema_file(schema || "", AppData));
};

const run_phx_gen_schema = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const { generate, AppData } = generator,
    { schema, databaseTable } = generate,
    { WebDir, UmbrellaDir } = AppData,
    source = (genTypes.Schema || genTypes.ImmutableGlobal)?.["ex"] || {},
    _logged = log({ level: 9 }, "Gen schema source: ", source),
    command =
      `cd apps/${basename(WebDir)} && mix phx.gen.schema ${schema} ${databaseTable}` +
      Object.keys(source)
        .map((k) => ` ${k}:${source[k]}`)
        .join("") +
      mainMigrationDirFlag(generator.AppData) +
      " --no-prompts";

  log({ level: 2, color: "BLUE" }, `Generating Phoenix Schema and Migrations for ${schema}`);
  return execute({ command, dir: UmbrellaDir }, "gen_schema");
};

const gen_schema = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const { generate } = generator,
    { schema } = generate,
    keepSchemaToAvoidOverwritePromptAndDuplicateMigration = schema_exists(generator);

  if (keepSchemaToAvoidOverwritePromptAndDuplicateMigration) {
    log(
      { level: 2, color: "YELLOW" },
      `Schema ${schema} already exists, keeping it and its migration. Add a migration for any field changes.`,
    );
    return [];
  }

  return run_phx_gen_schema(generator, genTypes);
};

export { gen_schema, schema_exists };
