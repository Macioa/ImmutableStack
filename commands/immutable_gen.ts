import { exitOnError } from "@/utils/exit";
/*
** Immutable Generator **
    Generate elixir and react code from a genfile
      - requires a genfile path as an argument
*/

import * as path from "path";
import { gen_phx } from "@/composite/gen_phoenix";
import { gen_react } from "@/composite/gen_react";
import { readGenFile } from "@/readers/genfile";
import { AppData, getAppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { timed } from "@/utils/profile";
import { Names } from "@/utils/string";

setLogLevel(5);
applyPinnedVersions(__dirname);

type ImmutableGenerator = {
  name: Names;
  AppData: AppData;
  ui_path: string;
  generate: {
    requests?: ImmutableRequests;
    stateSlice?: ImmutableStateSlice;
    http_controller?: ImmutableController;
    channel_controller?: string;
    context?: ImmutableContext;
    databaseTable?: string;
    schema?: string;
    tstype?: string;
    appstate?: string;
    factory?: boolean;
    test?: boolean;
    demoComponents?: boolean;
  };

  [key: string]: any;
};

interface ImmutableContext {
  name: string;
  apiFunctions: string[];
}

interface ImmutableController {
  name: string;
  routes: string[];
}

interface ImmutableStateSlice {
  name: string;
  reducers?: string[];
  selectors?: string[];
}

interface ImmutableRequests {
  requestFunctions: string[];
}

interface Dict {
  [key: string]: string | Dict;
}

interface TypeDict {
  name?: string | null;
  ts: Dict;
  ex: Dict;
}

enum GenTypesKey {
  ImmutableGlobal = "ImmutableGlobal",
  AppState = "AppState",
  InitialAppState = "InitialAppState",
  TransitoryState = "TransitoryState",
  Schema = "Schema",
  DatabaseTable = "DatabaseTable",
  TsType = "TsType",
}

type GenTypes = { [key in GenTypesKey]?: TypeDict };

const startGen = async (filePath: string, { quick }: { quick: boolean }) => {
  start_quick_mode((await getAppData())?.AppNameSnake || "app", "gen", { quick });

  log({ level: 1, color: "GREEN" }, `\n\n Reading genfile...\n\n`);
  return timed("read genfile", () => readGenFile(filePath));
};

const generate = async (filePath: string, { quick }: { quick: boolean }) => {
  const { generator, genTypes } = await startGen(filePath, { quick }),
    { name, AppData } = generator,
    { pluralUpperCamel, singleSnake } = name,
    { AppNameCaps, UmbrellaDir } = AppData;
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

const main = async () => {
  const argv = process.argv.slice(2),
    { quick } = parseFlags(argv),
    args = positionalArgs(argv),
    filePath = path.resolve(args[0]);
  if (args.length < 1) {
    console.error("Please provide the input file path as an argument.");
    process.exit(1);
  }

  return generate(filePath, { quick });
};

main().catch(exitOnError);
export type {
  Dict,
  GenTypes,
  GenTypesKey,
  ImmutableContext,
  ImmutableController,
  ImmutableGenerator,
  Names,
  TypeDict,
};
