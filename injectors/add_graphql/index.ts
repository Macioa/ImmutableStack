/**
 * Wires the GraphQL server's app: its route, supervisor child and deps, then the APIs it covers with
 * the repos and access rules of their entities. Every edit is made once, so lists and rules someone
 * changed stay as they are.
 *
 * @module injectors/add_graphql/index
 * @example
 * ```ts
 * import { cover_apis, inject_graphql_server } from "@/injectors/add_graphql";
 * await inject_graphql_server(appData);
 * await cover_apis(appData, ["web", "billing"]);
 * ```
 */
import { readFileSync } from "fs";
import { inject_account_plug, inject_tenant_error } from "@/injectors/gen_phoenix/inject_tenant";
import { with_child } from "@/injectors/shared/app_children";
import { with_mix_dep } from "@/injectors/shared/mix_deps";
import { API_SCOPE } from "@/injectors/shared/router_scopes";
import { rewrite_file, rewrite_if_exists } from "@/injectors/shared/whole_file";
import { gen_graphql_auth, with_signed_out_test } from "@/generators/add_graphql";
import type { AppData } from "@/readers/get_app_data";
import {
  get_graphql_entities,
  get_own_repo,
  GraphqlEntity,
  has_own_schemas,
} from "@/readers/get_graphql_sources";
import { has_auth_app } from "@/utils/auth_app";
import { commaList } from "@/utils/comma_list";
import { hasTenantRepo } from "@/utils/db_names";
import { edit_once } from "@/utils/edit_once";
import { graphqlNames, has_graphql } from "@/utils/graphql_names";
import { immLibDep } from "@/utils/imm_libs";
import { log } from "@/utils/logger";
import { join } from "@/utils/path";

const CALLER = "inject_graphql";

const APIS = /(\bapis: \[)([^\]]*)(\])/;
const REPOS = /(\brepos: \[)([^\]]*)(\])/;
const REPOS_LINE = /(\n\s*)(repos: \[[^\]]*\],)/;
const RULES = /(@access %\{)([^}]*)(\})/;
const NO_AUTH = /\bauth: false\b/;

type Edit = (content: string) => string;

/** Says what to add by hand when someone rewrote the line this edit looks for */
const warn_missing = (file: string, entry: string) =>
  log(
    { level: 1, color: "RED" },
    `\nCould not find where to add "${entry}" in ${file}: add it by hand.\n`,
  );

/** The list's text with the entry at its end, whether the formatter left a trailing comma or not */
const appended = (items: string, entry: string) =>
  [items.trim().replace(/,$/, ""), entry].filter(Boolean).join(", ");

/** Whether the list names it: the whole name, so :my_app_bill is not found in :my_app_billing */
const isListed = (items: string, name: string) =>
  new RegExp(`(?<![\\w.])${name.replace(/\./g, "\\.")}(?![\\w.])`).test(items);

const withEntry =
  (file: string, list: RegExp, name: string, entry: string): Edit =>
  (content) => {
    const found = content.match(list);
    if (!found) return (warn_missing(file, entry), content);
    return isListed(found[2], name)
      ? content
      : content.replace(
          list,
          (_, open, items, close) => `${open}${appended(items, entry)}${close}`,
        );
  };

const inject_graphql_route = (appData: AppData) =>
  edit_once(
    graphqlNames(appData).GraphqlRouter,
    "ImmQL.Plug",
    API_SCOPE,
    (scope) =>
      `  scope "/graphql" do\n    pipe_through(:api)\n    forward("/", ImmQL.Plug, GraphqlWeb.GraphQL)\n  end\n\n${scope}`,
    CALLER,
  );

const inject_graphql_child = (appData: AppData) =>
  rewrite_file(
    join(graphqlNames(appData).GraphqlLib, "application.ex"),
    with_child("GraphqlWeb.GraphQL"),
    CALLER,
  );

const inject_graphql_dep = (appData: AppData, dep: string) =>
  rewrite_file(join(graphqlNames(appData).GraphqlDir, "mix.exs"), with_mix_dep(dep), CALLER);

/** The route, the supervisor child, which builds the schema at boot, and the imm_ql dep */
const inject_graphql_server = async (appData: AppData) =>
  [
    inject_graphql_route(appData),
    await inject_graphql_child(appData),
    await inject_graphql_dep(appData, immLibDep("imm_ql")),
  ].flat();

const edit_graphql = (appData: AppData, edits: Edit[]) =>
  rewrite_file(
    graphqlNames(appData).GraphqlFile,
    (content) => edits.reduce((text, edit) => edit(text), content),
    CALLER,
  );

const repoEdit = (appData: AppData, name: string, repo: string): Edit[] => {
  const { GraphqlFile } = graphqlNames(appData);
  return repo ? [withEntry(GraphqlFile, REPOS, name, `{${name}, ${repo}}`)] : [];
};

/** An embedded field is read as the text it was made from */
const embedTypeEdit: Edit = (content) =>
  content.includes("ImmEmbed.Type")
    ? content
    : content.replace(REPOS_LINE, "$1$2$1types: %{ImmEmbed.Type => :string},");

const entityEdits = (appData: AppData, { Schema, repo, embedded }: GraphqlEntity) => [
  ...repoEdit(appData, Schema, repo),
  ...(embedded ? [embedTypeEdit] : []),
];

const apiEdits = (appData: AppData, api: string) => {
  const { GraphqlFile } = graphqlNames(appData),
    app = `:${appData.AppNameSnake}_${api}`;
  return [
    withEntry(GraphqlFile, APIS, app, app),
    ...(has_own_schemas(appData, api) ? repoEdit(appData, app, get_own_repo(appData, api)) : []),
  ];
};

/** The rules of REST for the entities, in the server's access rules */
const inject_graphql_rules = (appData: AppData, entities: GraphqlEntity[]) => {
  const { GraphqlAuthFile } = graphqlNames(appData),
    edits = entities
      .filter(({ rule }) => rule)
      .map(({ Schema, rule }) => withEntry(GraphqlAuthFile, RULES, Schema, `${Schema} => ${rule}`));
  return rewrite_file(
    GraphqlAuthFile,
    (content) => edits.reduce((text, edit) => edit(text), content),
    CALLER,
  );
};

/** Once a tenant entity exists, the router reads the account and answers a request without one as 400 */
const inject_graphql_account = (appData: AppData) => {
  const { GraphqlRouter } = graphqlNames(appData);
  return hasTenantRepo(appData)
    ? [inject_account_plug(GraphqlRouter, appData), inject_tenant_error(GraphqlRouter, appData)]
    : [];
};

const usesAccessRules = (appData: AppData) =>
  readFileSync(graphqlNames(appData).GraphqlFile, "utf8").includes("auth: GraphqlWeb.GraphQL.Auth");

/** The repos, access rules and current account the entities need */
const inject_graphql_entities = async (appData: AppData, entities: GraphqlEntity[]) =>
  [
    await edit_graphql(
      appData,
      entities.flatMap((entity) => entityEdits(appData, entity)),
    ),
    usesAccessRules(appData) ? await inject_graphql_rules(appData, entities) : [],
    ...inject_graphql_account(appData),
  ].flat();

const inject_own_schemas_dep = (appData: AppData, api: string) =>
  has_own_schemas(appData, api)
    ? inject_graphql_dep(appData, `{:${appData.AppNameSnake}_${api}, in_umbrella: true}`)
    : Promise.resolve([]);

/** Adds APIs to the server, with the repos and access rules of their entities */
const cover_apis = async (appData: AppData, apis: string[]) => {
  const _deps = await apis.reduce<Promise<unknown>>(
      (done, api) => done.then(() => inject_own_schemas_dep(appData, api)),
      Promise.resolve([]),
    ),
    edited = await edit_graphql(
      appData,
      apis.flatMap((api) => apiEdits(appData, api)),
    );
  return [
    edited,
    await inject_graphql_entities(
      appData,
      apis.flatMap((api) => get_graphql_entities(appData, api)),
    ),
  ].flat();
};

/** The covered APIs by their add_api name */
const covered_apis = (appData: AppData) => {
  const list = readFileSync(graphqlNames(appData).GraphqlFile, "utf8").match(APIS)?.[2] || "";
  return commaList(list).map((app) => app.replace(`:${appData.AppNameSnake}_`, ""));
};

/** Turns on the access rules, with those of every covered API. Until then anyone can read */
const inject_graphql_auth = async (appData: AppData) => {
  const rules = await gen_graphql_auth(appData),
    used = await edit_graphql(appData, [
      (content) => content.replace(NO_AUTH, "auth: GraphqlWeb.GraphQL.Auth"),
    ]),
    test = await rewrite_if_exists(
      graphqlNames(appData).GraphqlTestFile,
      with_signed_out_test,
      CALLER,
    ),
    entities = covered_apis(appData).flatMap((api) => get_graphql_entities(appData, api));
  return [rules, used, test, await inject_graphql_entities(appData, entities)].flat();
};

/** For add_auth: a server made before the project had auth gets its access rules */
const sync_graphql_auth = (appData: AppData) =>
  has_graphql(appData) && has_auth_app(appData)
    ? inject_graphql_auth(appData)
    : Promise.resolve([]);

/** For gen: ImmQL finds a new entity of a covered API by itself, and this gives it its repo and rule */
const sync_graphql_entity = (appData: AppData, api: string, Schema: string) =>
  has_graphql(appData) && covered_apis(appData).includes(api)
    ? inject_graphql_entities(
        appData,
        get_graphql_entities(appData, api).filter((entity) => entity.Schema === Schema),
      )
    : Promise.resolve([]);

export {
  cover_apis,
  covered_apis,
  inject_graphql_auth,
  inject_graphql_server,
  sync_graphql_auth,
  sync_graphql_entity,
};
