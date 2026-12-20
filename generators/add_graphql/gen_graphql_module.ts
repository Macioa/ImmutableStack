/**
 * Writes the GraphQL server's ImmQL module, with a blank whitelist and blacklist. The APIs and repos
 * are added to it by injectors/add_graphql. It is written once, so a rerun keeps the edited lists.
 *
 * @module generators/add_graphql/gen_graphql_module
 * @example
 * ```ts
 * import { gen_graphql_module } from "@/generators/add_graphql/gen_graphql_module";
 * await gen_graphql_module(appData);
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import type { AppData } from "@/readers/get_app_data";
import { graphqlNames } from "@/utils/graphql_names";

const gen_graphql_module = (appData: AppData) => {
  const { AppNameSnake, AppNameCamel } = appData,
    { GraphqlLib } = graphqlNames(appData),
    content = `defmodule GraphqlWeb.GraphQL do
  @moduledoc """
  The project's GraphQL API, served at POST /graphql.

  ImmQL finds the schemas that the controllers of \`:apis\` use, and the two lists choose what
  clients can reach. Secrets (tokens, redacted and virtual fields) stay hidden unless the
  whitelist names them.

  | Provided | Meaning |
  |---|---|
  | Only a whitelist | All other schemas are blacklisted |
  | Only a blacklist | All other schemas are whitelisted |
  | Both | A whitelist with exceptions |
  | Neither (both blank) | Every schema the APIs use is exposed |

  Removing the last whitelist entry exposes every schema again. Writes are off: add them to
  \`:operations\` to turn them on.

  ## Examples

      whitelist [:posts, users: [:id, :email]]
      blacklist posts: [:internal_notes]

      GraphqlWeb.GraphQL.list()
      # => the exposed tables and fields
  """
  use ImmQL,
    apis: [],
    otp_app: :${AppNameSnake},
    repo: ${AppNameCamel}.Repo,
    repos: [],
    auth: false,
    operations: [:get, :list]

  whitelist []
  blacklist []
end
`;

  return generateFileOnce(
    { dir: GraphqlLib, filename: "graphql.ex", content },
    "gen_graphql_module",
  );
};

export { gen_graphql_module };
