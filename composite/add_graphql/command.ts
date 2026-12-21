/**
 * The add_graphql command's operations: its args, the check that the APIs exist, quick mode,
 * generation and its log.
 *
 * @module composite/add_graphql/command
 * @example
 * ```ts
 * import { parse_graphql_args, run_add_graphql } from "@/composite/add_graphql/command";
 * const { apis, port } = parse_graphql_args(["web", "partner", "4010"], USAGE);
 * await run_add_graphql(appData, apis, { port, quick: true });
 * ```
 */
import { add_graphql } from "@/composite/add_graphql";
import { mix_deps_get } from "@/runners/install";
import type { AppData } from "@/readers/get_app_data";
import { get_api_names } from "@/readers/get_graphql_sources";
import { commaList } from "@/utils/comma_list";
import { exitWithUsage, fail, requirePortInRange, toSnakeName } from "@/utils/command";
import { graphqlNames, has_graphql } from "@/utils/graphql_names";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";

type RunAddGraphqlOptions = { port?: number; quick?: boolean };

const DEFAULT_API = "web";

const isNumber = (arg: string) => /^\d+$/.test(arg);

/** A number is the server's port; every other argument names an API, and none means the main web app */
const parse_graphql_args = (args: string[], usage: string[]) => {
  const ports = args.filter(isNumber),
    named = args.filter((arg) => !isNumber(arg)).flatMap(commaList),
    apis = [...new Set(named.map(toSnakeName))],
    port = requirePortInRange(ports[0]);

  if (ports.length > 1) exitWithUsage(usage);

  return { apis: apis.length ? apis : [DEFAULT_API], port };
};

/** An API is named as in add_api (partner) or by its app (my_app_partner). Exits on an unknown one */
const resolve_apis = (appData: AppData, apis: string[]) => {
  const known = get_api_names(appData),
    names = apis.map((api) => api.replace(new RegExp(`^${appData.AppNameSnake}_`), "")),
    unknown = names.filter((name) => !known.includes(name));
  return unknown.length
    ? fail(`Unknown API: ${unknown.join(", ")}\nAPIs in this project: ${known.join(", ")}`)
    : names;
};

const warn_port_ignored = (port?: number) =>
  port &&
  log(
    { level: 1, color: "YELLOW" },
    `\nThe GraphQL server is there already and keeps its port: ${port} was not used.\n`,
  );

/** Adds the GraphQL server, or the APIs to the one there is */
const run_add_graphql = async (
  appData: AppData,
  given: string[],
  { port, quick }: RunAddGraphqlOptions = {},
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    apis = resolve_apis(appData, given),
    { GraphqlApp, GraphqlFile } = graphqlNames(appData),
    _port = has_graphql(appData) && warn_port_ignored(port),
    _quick = start_quick_mode(AppNameSnake, "add_graphql", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating GraphQL server: ${GraphqlApp} for ${apis.join(", ")}\n\n`,
    );

  await run_command(async () => {
    await add_graphql(appData, apis, { port });
    await mix_deps_get(UmbrellaDir, "add_graphql", { skipUi: true });
    writeLog(UmbrellaDir, `add_graphql_${apis.join("_")}`);
  });

  log(
    { level: 1, color: "GREEN" },
    `\n\nGraphQL server ${GraphqlApp} covers ${apis.join(", ")}: POST /graphql.\n`,
  );
  log(
    { level: 1, color: "YELLOW" },
    `Every schema these APIs use is exposed. Update the whitelist and blacklist in ${GraphqlFile}, then check GraphqlWeb.GraphQL.list().\n`,
  );
};

export { parse_graphql_args, run_add_graphql };
