import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { mainMigrationDirFlag } from "@/utils/db_names";

const gen_context = async (generator: any, source: any) => {
  const gen = generator.generate;
  const command =
    `mix phx.gen.context ${gen.context} ${gen.schema}` +
    Object.keys(source)
      .map((k) => ` ${k}:${source[k]}`)
      .join("") +
    mainMigrationDirFlag(generator.AppData) +
    " --no-prompts";

  log(
    { level: 2, color: "BLUE" },
    `Generating Phoenix Context: ${gen.context}`,
  );
  return execute({ command, dir: generator.AppData.WebDir }, "gen_context");
};

export { gen_context };
