/**
 * The gen command's operations: quick mode, reading the genfile, generation and its log.
 *
 * @module composite/gen/command
 * @example
 * ```ts
 * import { run_gen } from "@/composite/gen/command";
 * await run_gen(".genfile_animal.ts", { quick: true });
 * ```
 */
import { has_auth_app } from "@/composite/add_auth";
import { gen_phx } from "@/composite/gen_phoenix";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { gen_react } from "@/composite/gen_react";
import { readGenFile } from "@/readers/genfile";
import { getAppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { timed } from "@/utils/profile";

type RunGenOptions = { quick: boolean };

/** Starts quick mode, then reads the genfile
 */
const startGen = async (filePath: string, { quick }: RunGenOptions) => {
  start_quick_mode((await getAppData())?.AppNameSnake || "app", "gen", { quick });

  log({ level: 1, color: "GREEN" }, `\n\n Reading genfile...\n\n`);
  return timed("read genfile", () => readGenFile(filePath));
};

/** Tags are not checked against the database (they may be added later), only that auth exists
 */
const require_auth_for_tags = ({ generate, AppData }: ImmutableGenerator) => {
  const tags = [
    ...(generate.http_controller?.auth_tags || []),
    ...(generate.live?.auth_tags || []),
  ];
  if (tags.length && !has_auth_app(AppData))
    throw new Error(
      `auth_tags ${JSON.stringify(tags)} need the auth app: run immutable -add_auth first`,
    );
};

/** Why the genfile cannot have tenant: true, if it cannot */
const tenant_problem = ({ generate, AppData, target, db }: ImmutableGenerator) => {
  if (!has_auth_app(AppData)) return "needs the auth app: run immutable -add_auth first";
  if (generate.live || generate.liveRequests)
    return "does not work with live or liveRequests, which would send every account's rows: remove them";
  return target.Db.Main ? "" : `works only with the main database, not db: "${db}"`;
};

/** Stops before anything is written, so a refused genfile leaves the project as it was
 */
const require_tenant_support = (generator: ImmutableGenerator) => {
  const problem = generator.tenant ? tenant_problem(generator) : "";
  if (problem) throw new Error(`tenant: true ${problem}`);
};

/** Generates the react and phoenix code for the genfile and logs what was generated
 */
const run_gen = async (filePath: string, { quick }: RunGenOptions) => {
  const { generator, genTypes } = await startGen(filePath, { quick }),
    { name, AppData } = generator,
    { pluralUpperCamel, singleSnake } = name,
    { AppNameCaps, UmbrellaDir } = AppData;
  require_auth_for_tags(generator);
  require_tenant_support(generator);
  setUmbrellaDirCache(UmbrellaDir);

  await run_command(async () => {
    log({ level: 1, color: "BLUE" }, `\nGenerating front end components...`);
    await timed("react generators", () => gen_react(generator, genTypes));

    log({ level: 1, color: "BLUE" }, `\nGenerating server components...`);
    await timed("phoenix generators", () => gen_phx(generator, genTypes));
  });

  writeLog(UmbrellaDir, `generate_${singleSnake}`);

  log({ level: 1, color: "GREEN" }, `\n\Generation Complete.\n\nGenerated ${pluralUpperCamel}\n`);
  log({ level: 1, color: "TEAL" }, `    in ${AppNameCaps} App\n\n`);
  log(
    { level: 2, color: "YELLOW" },
    "\nDon't forget to update your repository by running migrations:",
  );
  log({ level: 4, color: "BLUE" }, `    yarn d.mig\n`);
  log({ level: 4, color: "BLUE" }, `          or\n`);
  log({ level: 4, color: "BLUE" }, `    mix ecto.migrate\n`);
};

export { run_gen };
