/**
 * Names and files of the GraphQL server's app (<app>_graphql, GraphqlWeb), and whether a project has it.
 *
 * @module utils/graphql_names
 * @example
 * ```ts
 * import { graphqlNames, has_graphql } from "@/utils/graphql_names";
 * const { GraphqlApp, GraphqlFile } = graphqlNames(appData);
 * if (has_graphql(appData)) await cover_apis(appData, ["billing"]);
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import type { AppData } from "@/readers/get_app_data";

const GRAPHQL_API = { ApiNameSnake: "graphql", ApiNameCamel: "GraphqlWeb" };

type GraphqlNames = {
  /** my_app_graphql */
  GraphqlApp: string;
  /** <umbrella>/apps/my_app_graphql */
  GraphqlDir: string;
  /** <GraphqlDir>/lib/my_app_graphql */
  GraphqlLib: string;
  /** The ImmQL module, GraphqlWeb.GraphQL: the APIs, the repos and the whitelist and blacklist */
  GraphqlFile: string;
  /** GraphqlWeb.GraphQL.Auth: who may read each schema */
  GraphqlAuthFile: string;
  GraphqlRouter: string;
  GraphqlTestFile: string;
};

const graphqlNames = ({ AppNameSnake, AppDir }: AppData): GraphqlNames => {
  const GraphqlApp = `${AppNameSnake}_${GRAPHQL_API.ApiNameSnake}`,
    GraphqlDir = join(AppDir, GraphqlApp),
    GraphqlLib = join(GraphqlDir, "lib", GraphqlApp);
  return {
    GraphqlApp,
    GraphqlDir,
    GraphqlLib,
    GraphqlFile: join(GraphqlLib, "graphql.ex"),
    GraphqlAuthFile: join(GraphqlLib, "graphql/auth.ex"),
    GraphqlRouter: join(GraphqlLib, "router.ex"),
    GraphqlTestFile: join(GraphqlDir, "test", GraphqlApp, "graphql_test.exs"),
  };
};

const has_graphql = (appData: AppData) => existsSync(graphqlNames(appData).GraphqlFile);

export { GRAPHQL_API, graphqlNames, has_graphql };
export type { GraphqlNames };
