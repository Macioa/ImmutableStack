/**
 * Reads what the GraphQL server needs to know of an API: the repo of schemas kept in the API's own
 * app, and for each generated entity its schema, access rule and database.
 *
 * ImmQL finds the schemas itself when it compiles. A schema no generated controller serves gets no
 * rule here, so it answers "Forbidden" until someone writes one.
 *
 * @module readers/get_graphql_sources
 * @example
 * ```ts
 * import { get_graphql_entities } from "@/readers/get_graphql_sources";
 * get_graphql_entities(appData, "web");
 * // [{ Schema: "MyApp.Report", rule: "[access: [:reports]]", repo: "", embedded: false }]
 * ```
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import { basename } from "path";
import { api_paths } from "@/generators/add_api/api_paths";
import { join } from "@/utils/path";
import { readIfExists } from "@/utils/read_file";
import { camelToSnake } from "@/utils/string";
import { dbNames } from "@/utils/db_names";
import { GRAPHQL_API } from "@/utils/graphql_names";
import type { AppData } from "@/readers/get_app_data";

type GraphqlEntity = {
  /** MyApp.Report */
  Schema: string;
  /** Its entry in the access rules, empty when its controller declares none GraphQL can check */
  rule: string;
  /** Its repo, empty for the main one */
  repo: string;
  /** Whether it has an embedded (imm_embed) field */
  embedded: boolean;
};

const ENTITY = /alias ([\w.]+)Context\b/g;
const CONTEXT_REPO = /alias ([\w.]+), as: Repo\b/;
const TAG = `:(?:\\w+|"[^"]+")`;
const CHECKABLE_RULE = new RegExp(
  `^(?:access: \\[${TAG}(?:, ${TAG})*\\]|owner: \\[account: :current\\]|, )+$`,
);
const SIGNED_IN = [":user", ":public"];

const elixirFiles = (dir: string): string[] =>
  existsSync(dir)
    ? (readdirSync(dir, { recursive: true }) as string[])
        .filter((file) => file.endsWith(".ex"))
        .map((file) => join(dir, file))
    : [];

/** The project's APIs by their add_api name (web, billing), without the GraphQL server */
const get_api_names = ({ AppNameSnake, WebApiDirs }: AppData) =>
  WebApiDirs.map((dir) => basename(dir).replace(`${AppNameSnake}_`, "")).filter(
    (name) => name !== GRAPHQL_API.ApiNameSnake,
  );

const apiLib = ({ AppDir, AppNameSnake }: AppData, api: string) =>
  join(api_paths({ AppDir, AppNameSnake, ApiNameSnake: api }).appDir, "lib");

/** The @auth a controller declares right above an action */
const declaredAuth = (controller: string, action: string) =>
  controller.match(new RegExp(`@auth ([^\\n]+)\\n\\s*def ${action}\\(`))?.[1].trim() || "";

/** GraphQL reads with one rule per schema, so list and get have to agree on it */
const ruleOf = (controller: string) => {
  const index = declaredAuth(controller, "index"),
    agreed = index === declaredAuth(controller, "show") ? index : "";
  if (SIGNED_IN.includes(agreed)) return ":user";
  return CHECKABLE_RULE.test(agreed) ? `[${agreed}]` : "";
};

const toEntity =
  (appData: AppData, controller: string) =>
  (Schema: string): GraphqlEntity => {
    const { LibDir, AppNameSnake } = appData,
      file = camelToSnake(Schema.split(".").pop() || ""),
      context = readIfExists(join(LibDir, `lib/${file}_context.ex`)),
      schema = readIfExists(join(LibDir, `lib/${AppNameSnake}/${file}.ex`)),
      repo = context.match(CONTEXT_REPO)?.[1] || "";
    return {
      Schema,
      rule: ruleOf(controller),
      repo: repo === dbNames(appData, AppNameSnake).Repo ? "" : repo,
      embedded: schema.includes("ImmEmbed.Schema"),
    };
  };

const controllerEntities = (appData: AppData) => (file: string) => {
  const controller = readFileSync(file, "utf8"),
    schemas = [...controller.matchAll(ENTITY)]
      .map(([, Schema]) => Schema)
      .filter((Schema) => new RegExp(`alias ${Schema}\\r?\\n`).test(controller));
  return schemas.map(toEntity(appData, controller));
};

/** The generated entities an API serves */
const get_graphql_entities = (appData: AppData, api: string): GraphqlEntity[] =>
  elixirFiles(apiLib(appData, api))
    .filter((file) => file.endsWith("_controller.ex"))
    .flatMap(controllerEntities(appData));

/** Whether the API's own app defines schemas, as billing does */
const has_own_schemas = (appData: AppData, api: string) =>
  elixirFiles(apiLib(appData, api)).some((file) =>
    /^\s*schema\(?\s*"/m.test(readFileSync(file, "utf8")),
  );

/** The repo of an API's own schemas: its database's when it has one (add_db), else empty for the main one */
const get_own_repo = (appData: AppData, api: string) => {
  const { DbDir, Repo } = dbNames(appData, api);
  return existsSync(DbDir) ? Repo : "";
};

export { get_api_names, get_graphql_entities, get_own_repo, has_own_schemas };
export type { GraphqlEntity };
