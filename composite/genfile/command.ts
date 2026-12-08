/**
 * The genfile command's operations: quick mode, then a new genfile or an update of the existing one.
 *
 * @module composite/genfile/command
 * @example
 * ```ts
 * import { run_genfile } from "@/composite/genfile/command";
 * await run_genfile("animal", { quick: true });
 * ```
 */
import fs from "fs";
import { join } from "@/utils/path";
import { getNamesFromSingularSnakeCase as getNames } from "@/utils/string";
import { log } from "@/utils/logger";
import { getAppData } from "@/readers/get_app_data";
import { start_quick_mode } from "@/utils/quick";

type RunGenfileOptions = { quick: boolean };

// Creates .genfile_<name>.ts in the current dir, or updates it when it exists
const run_genfile = async (genName: string, { quick }: RunGenfileOptions) => {
  const file = join(process.cwd(), `.genfile_${genName}.ts`);
  start_quick_mode((await getAppData())?.AppNameSnake || "app", "genfile", { quick });
  return fs.existsSync(file) ? update_genfile(genName, file) : await new_genfile(genName, file);
};

// Writes a new genfile for the entity, with its types and generator to customize
const new_genfile = async (genName: string, file: string) => {
  const { singleUpperCamel, singleLowerCamel, pluralUpperCamel, pluralLowerCamel, pluralSnake } =
      getNames(genName) || {},
    _appData = await getAppData(),
    tsContent = `
/*
                    *****************************
                *** APPLICATION TYPE DECLARATIONS ***

  Specify properties for ${singleLowerCamel} types.

     Global will be used when other types are not specified. If all types are specified, Global will be ignored. 
       If genfile is run again with the same name argument, global will be propagated to all other types which can then be customized.

                    *****************************
*/

interface ImmutableGlobal
  extends GenType<{
//    * ${singleUpperCamel} * 
    example1: integer;
    example2: string;
    example3: float;
  }> {}

interface AppState
  extends GenType<{
    ${singleLowerCamel}: ${singleUpperCamel} | null;
    ${pluralLowerCamel}: ${singleUpperCamel}[];
  }> {}
interface InitialAppState extends AppState {
  ${singleLowerCamel}: null;
  ${pluralLowerCamel}: [];
}
interface Schema extends GenType<{
  // Schema here or use Global
}> {}
interface DatabaseTable extends GenType<{
  // DatabaseTable here or use Global
}> {}
interface TsType extends GenType<{
  // TsType here or use Global
}> {}

/*
                    ****************************
                        *** GENERATOR ***

  Comment out unwanted functionality or add new functionality for generation.

                    ****************************
*/
const Immutable: ImmutableGenerator = {
  name: "${genName}",
  // Where the code goes. Leave a value empty for its default.
  api: "", // web API from add_api (default: web, the main web app)
  db: "", // database from add_db (default: the main database)
  ui: [], // UI or mobile app names whose store gets the reducer (default: every UI and mobile app)
  generate: {
    // BACK END
    http_controller: {
      name: "${singleUpperCamel}Controller",
      // Access tag or group names required by every route (any one grants access). Needs add_auth.
      auth_tags: [],
      routes: [
        "routed_index(conn, entity_queries, page_queries) when entity_queries == %{}",
        "routed_index(conn, entity_queries, page_queries) when entity_queries != %{}",
        "create(conn, ${genName}_list) when is_list(${genName}_list)",
        "create(conn, ${genName}_params)",
        "show(conn, ${genName}_list) when is_list(${genName}_list)",
        'show(conn, %{"id" => id})',
        "update(conn, ${genName}_list) when is_list(${genName}_list)",
        "update(conn, ${genName}_params) when is_map(${genName}_params)",
        "delete(conn, ${genName}_list) when is_list(${genName}_list)",
        'delete(conn, %{"id" => id})',
        // "custom_route(conn, %{destructured: params})"
      ],
    },
    channel_controller: "${genName}_channel",
    context: {
      name: "${singleUpperCamel}Context",
      apiFunctions: [
        "create_${genName}(attrs) when is_list(attrs)",
        "create_${genName}(${genName}_params) when is_map(${genName}_params)",
        "delete_${genName}(${pluralLowerCamel}) when is_list(${pluralLowerCamel})",
        "delete_${genName}(${genName}_params) when is_map(${genName}_params)",
        "delete_${genName}(id) when is_binary(id)",
        "get_${genName}!(${pluralLowerCamel}) when is_list(${pluralLowerCamel})",
        "get_${genName}!(${genName}_params) when is_map(${genName}_params)",
        "get_${genName}!(id) when is_binary(id)",
        "list_${pluralLowerCamel}(page_query \\ %{})",
        "list_${pluralLowerCamel}_by(entity_queries, page_queries \\ %{})",
        "update_${genName}(${pluralLowerCamel}) when is_list(${pluralLowerCamel})",
        "update_${genName}(attrs) when is_map(attrs)",
        // "custom_api_function(\${key: _value}) when is_binary('guard_clause')",
      ],
    },
    schema: "${singleUpperCamel}",
    databaseTable: "${pluralSnake}",
    // Server pushes, the way LiveView does them. Needs context and schema.
    //   The context broadcasts every write; ${singleUpperCamel}Live.Stream holds mount and handle_info
    //   (a LiveView can use it too); ${singleUpperCamel}Live.SSE streams it at GET /sse/${genName}.
    live: {
      // Access tag or group names required by the stream (any one grants access). Needs add_auth.
      auth_tags: [],
      // handle_info: what each broadcast does to the list, as stream_insert / stream_delete would
      created: "insert_at_start", // "insert" | "insert_at_start" | "insert_at_end"
      updated: "insert",
      deleted: "delete",
    },

    // FRONT END
    // The UI side of live: use${singleUpperCamel}Live (mount + handle_info) in requests/${singleUpperCamel}Live.tsx,
    //   and insert${singleUpperCamel} / remove${singleUpperCamel} in the slice. Needs live and stateSlice.
    liveRequests: {
      name: "use${singleUpperCamel}Live",
    },
    requests: {
      requestFunctions: [
        "request${singleUpperCamel} = (${pluralLowerCamel}: ${singleUpperCamel}[], dispatch: Dispatch)",
        "create${singleUpperCamel} = (${pluralLowerCamel}: ${singleUpperCamel}[], dispatch: Dispatch)",
        "update${singleUpperCamel} = (${singleLowerCamel}: ${singleUpperCamel}[], dispatch: Dispatch)",
        "delete${singleUpperCamel} = (${singleLowerCamel}: ${singleUpperCamel}[], dispatch: Dispatch)",
        // "customRequest = (%{key: _value}, dispatch: Dispatch)",
      ],
    },
    stateSlice: {
      name: "${singleLowerCamel}Slice",
      reducers: [
        "set${singleUpperCamel}(state: ${singleUpperCamel}StoreState, action: PayloadAction<${singleUpperCamel}>",
        "set${pluralUpperCamel}(state: ${singleUpperCamel}StoreState, action: PayloadAction<${singleUpperCamel}[]>",
        // "customReducer(state, action: PayloadAction<${singleUpperCamel}>)",
      ],
      selectors: [
        "select${singleUpperCamel} = (state: GenericAppState)",
        "select${pluralUpperCamel} = (state: GenericAppState)",
        // "customSelector = (state: GenericAppState)",
      ],
    },
    appstate: "${singleUpperCamel}StoreState",
    tstype: "${singleUpperCamel}",
    factory: true,
    demoComponents: true,
    test: true,
  },
};


/*
                    ****************************
                        *** PRIMITIVES ***

  View and adjust primitive type associations between Elixir and Typescript

            type ex_type = ts_type & { __brand: 'ex_type'  };
                    ****************************
*/
type integer = number & { __brand: "integer" };
type float = number & { __brand: "float" };
type decimal = number & { __brand: "decimal" };
// type string = string & { __brand: 'string'  };
// type boolean = boolean & { __brand: 'boolean'  };
type date = string & { __brand: "date" };
type time = string & { __brand: "time" };
type naive_datetime = string & { __brand: "naive_datetime" };
type utc_datetime = string & { __brand: "utc_datetime" };
type binary = string & { __brand: "binary" };
type text = string & { __brand: "text" };
// array<string>, array<integer>, ...: an Ecto {:array, inner}; the inner type defaults to string
type array<T = string> = T[] & { __brand: "array" };
type map = object & { __brand: "map" };
type json = object & { __brand: "json" };
type id = number & { __brand: "id" };
type uuid = string & { __brand: "uuid" };
type binary_id = string & { __brand: "binary_id" };

/*




















                    ****************************
                        *** INTERNAL USE ***

  The following types are unused other than to provide in-editor type checking for the fields above

                    ****************************
*/

interface AllowedTypes {
  [key: string]:
    | integer
    | float
    | decimal
    | string
    | boolean
    | date
    | time
    | naive_datetime
    | utc_datetime
    | binary
    | text
    | array<any>
    | map
    | json
    | id
    | uuid
    | binary_id
    // unique types for appstate only
    | ${singleUpperCamel}
    | ${singleUpperCamel}[]
    | null;
}
interface ${singleUpperCamel} {}
type GenType<T extends AllowedTypes> = T;

interface ImmutableGenerator {
  name: string;
  api?: string;
  db?: string;
  ui?: string[];
  generate: ImmutableGenerate;
}

interface ImmutableGenerateBase {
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
  demoComponents?: boolean;
  test?: boolean;
}

// live needs the context and schema it broadcasts from; liveRequests needs live and a slice to fill
type ImmutableGenerate = ImmutableGenerateBase &
  (
    | { live?: never; liveRequests?: never }
    | { live: ImmutableLive; context: ImmutableContext; schema: string; liveRequests?: never }
    | {
        live: ImmutableLive;
        context: ImmutableContext;
        schema: string;
        liveRequests: ImmutableLiveRequests;
        stateSlice: ImmutableStateSlice;
        tstype: string;
        appstate: string;
      }
  );

type ImmutableLiveInsert = "insert" | "insert_at_start" | "insert_at_end";

interface ImmutableLive {
  auth_tags?: string[];
  created?: ImmutableLiveInsert;
  updated?: ImmutableLiveInsert;
  deleted?: "delete";
}

interface ImmutableLiveRequests {
  name: "use${singleUpperCamel}Live";
}

interface ImmutableController {
  name: string;
  routes: string[];
  auth_tags?: string[];
}

interface ImmutableContext {
  name: string;
  apiFunctions: string[];
}

interface ImmutableStateSlice {
  name: string;
  reducers?: string[];
  selectors?: string[];
}

interface ImmutableRequests {
  requestFunctions: string[];
}

export { Immutable };
export type {
  ImmutableGenerator,
  ImmutableGlobal,
  AppState,
  InitialAppState,
  Schema,
  DatabaseTable,
  TsType,
  ImmutableContext,
  ImmutableController,
  ImmutableRequests,
  ImmutableStateSlice,
  ImmutableLive,
  ImmutableLiveRequests,
};
`;
  fs.writeFileSync(`.genfile_${genName}.ts`, tsContent, "utf8");

  log({ level: 1, color: "GREEN" }, `\nCreated .genfile_${genName}.ts`);
  log({ level: 1, color: "BLUE" }, `    in ${file}\n\n`);
};

// Copies the ImmutableGlobal fields into every empty GenType interface of the genfile
const update_genfile = (genName: string, file: string) => {
  const fileContent = fs.readFileSync(file, "utf8"),
    interfaces = fileContent.match(/interface \w+\s+extends GenType<.*?> \{\}/gs),
    parsed = interfaces?.map((str: string) => parse_interface(str)),
    [_, global_def] = parsed?.find(([name, _]) => name === "ImmutableGlobal") || [],
    updated_interfaces = parsed?.map(([_name, definition, _fullstr], i: number) => {
      if (definition.length === 0 && global_def) {
        let res = "";
        interfaces?.[i].replace(
          /interface\s(\w+).*?extends\sGenType<\{(.*?)\}?> \{\}/gs,
          (_match, name) => {
            res = `interface ${name} extends GenType<{\n${global_def}\n}> {}`;
            return res;
          },
        );
        return res;
      } else return interfaces?.[i];
    });
  let updatedContent = fileContent;

  updated_interfaces?.forEach((interf, index) => {
    if (interf) updatedContent = updatedContent.replace(interfaces?.[index] || "", interf);
  });

  fs.writeFileSync(`.genfile_${genName}.ts`, updatedContent, "utf8");

  log({ level: 1, color: "GREEN" }, `\nUpdated .genfile_${genName}.ts`);
  log({ level: 1, color: "BLUE" }, `    in ${file}\n\n`);
};

// An interface's name, its fields and its full text
const parse_interface = (str: string): [string, string, string] => {
  const name = str.match(/interface\s(\w+)/)?.[1] || "",
    attr = str.match(/\w+\:\s\w+/gs)?.join("\n") || "";
  return [name, attr, str];
};

export { run_genfile };
