/**
 * Adds a GraphQL server (imm_ql) over the schemas the given APIs use, as an app and release component
 * of its own (<app>_graphql, graphql). A later run adds APIs to the same server.
 *
 * @module composite/add_graphql/index
 * @example
 * ```ts
 * import { add_graphql } from "@/composite/add_graphql";
 * await add_graphql(appData, ["web", "partner"], { port: 4010 });
 * ```
 */
import { existsSync } from "fs";
import { add_api } from "@/composite/add_api";
import { gen_graphql_module, gen_graphql_test } from "@/generators/add_graphql";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";
import { cover_apis, inject_graphql_auth, inject_graphql_server } from "@/injectors/add_graphql";
import { inject_packages_to_dep_manager } from "@/injectors/release";
import type { AppData } from "@/readers/get_app_data";
import { has_auth_app } from "@/utils/auth_app";
import { GRAPHQL_API, graphqlNames, has_graphql } from "@/utils/graphql_names";

type AddGraphqlOptions = { port?: number };

/** The app itself is an add_api app, so it runs, deploys and signs users in as every API does */
const add_graphql_app = (appData: AppData, { port }: AddGraphqlOptions) =>
  existsSync(graphqlNames(appData).GraphqlDir)
    ? []
    : add_api(resolve_api_port({ ...appData, ...GRAPHQL_API, ApiPort: port }), {
        movePackages: false,
      });

const add_graphql_server = async (appData: AppData, options: AddGraphqlOptions) => [
  await add_graphql_app(appData, options),
  await gen_graphql_module(appData),
  await gen_graphql_test(appData),
  await inject_graphql_server(appData),
  has_auth_app(appData) ? await inject_graphql_auth(appData) : [],
];

const add_graphql = async (appData: AppData, apis: string[], options: AddGraphqlOptions = {}) => {
  const server = has_graphql(appData) ? [] : await add_graphql_server(appData, options),
    covered = await cover_apis(appData, apis),
    packages = await inject_packages_to_dep_manager(appData);
  return [...server, covered, packages].flat(2);
};

export { add_graphql };
