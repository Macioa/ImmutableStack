/**
 * Generates Elixir (Phoenix) and React code for one entity from a genfile made with
 * and logs the generation. Run from the umbrella root.
 *
 * Usage: immutable -gen <genfile_path> [-quick]
 * Usage: immutable -genfile. Reads the genfile, writes the front end, then the server components,
 *
 * @module commands/immutable_gen
 * @example
 * ```sh
 * immutable -gen .genfile_post.ts
 * ```
 */
import type { GenTarget } from "@/readers/genfile/gen_target";
import * as path from "path";
import { exitOnError } from "@/utils/exit";
import { AppData } from "@/readers/get_app_data";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { Names } from "@/utils/string";
import { run_gen } from "@/composite/gen/command";

setLogLevel(5);
applyPinnedVersions(__dirname);

type ImmutableGenerator = {
  name: Names;
  AppData: AppData;
  api?: string;
  db?: string;
  tenant?: boolean;
  ui?: string[] | string;
  ui_path?: string; // legacy: one UI dir
  target: GenTarget;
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
    live?: ImmutableLive;
    liveRequests?: ImmutableLiveRequests;
  };

  [key: string]: any;
};

interface ImmutableContext {
  name: string;
  apiFunctions: string[];
}

type ImmutableLiveInsert = "insert" | "insert_at_start" | "insert_at_end";

// Server pushes for one entity: what each context broadcast does to the list
interface ImmutableLive {
  auth_tags?: string[];
  created?: ImmutableLiveInsert;
  updated?: ImmutableLiveInsert;
  deleted?: "delete";
}

interface ImmutableLiveRequests {
  name: string;
}

interface ImmutableController {
  name: string;
  routes: string[];
  auth_tags?: string[];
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

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  args = positionalArgs(argv);

const main = async () => {
  const filePath = path.resolve(args[0]);
  if (args.length < 1) {
    console.error("Please provide the input file path as an argument.");
    process.exit(1);
  }

  return run_gen(filePath, { quick });
};

main().catch(exitOnError);
export type {
  Dict,
  GenTypes,
  GenTypesKey,
  ImmutableContext,
  ImmutableController,
  ImmutableGenerator,
  ImmutableLive,
  ImmutableLiveInsert,
  ImmutableLiveRequests,
  Names,
  TypeDict,
};
