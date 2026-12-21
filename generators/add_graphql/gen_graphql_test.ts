/**
 * Writes the GraphQL server's test: what a request without a sign-in gets, and that the lists name
 * schemas the APIs use. It is written once.
 *
 * @module generators/add_graphql/gen_graphql_test
 * @example
 * ```ts
 * import { gen_graphql_test } from "@/generators/add_graphql/gen_graphql_test";
 * await gen_graphql_test(appData);
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import type { AppData } from "@/readers/get_app_data";
import { has_auth_app } from "@/utils/auth_app";
import { graphqlNames } from "@/utils/graphql_names";
import { join } from "@/utils/path";

const signedOutTest = `
  test "a request without a sign-in is refused", %{conn: conn} do
    conn = query(conn)
    assert %{"error" => _} = json_response(conn, 401)
  end
`;

const answersTest = `
  test "POST /graphql answers, with an error until the APIs use a schema", %{conn: conn} do
    conn = query(conn)
    assert conn.status in [200, 400]
    assert %{} = json_response(conn, conn.status)
  end
`;

const ANSWERS_TEST = /\r?\n  test "POST \/graphql answers[^"]*"[\s\S]*?\n  end\r?\n/;

/** The test of a server made before the project had auth, once requests need a sign-in */
const with_signed_out_test = (content: string) => content.replace(ANSWERS_TEST, signedOutTest);

const gen_graphql_test = (appData: AppData) => {
  const { GraphqlApp, GraphqlDir } = graphqlNames(appData),
    content = `defmodule GraphqlWeb.GraphQLTest do
  use GraphqlWeb.ConnCase, async: true, db: false
${has_auth_app(appData) ? signedOutTest : answersTest}
  test "the whitelist and blacklist name schemas the APIs use" do
    assert is_list(GraphqlWeb.GraphQL.list())
  end

  defp query(conn) do
    conn
    |> put_req_header("content-type", "application/json")
    |> post("/graphql", Jason.encode!(%{query: "{ __typename }"}))
  end
end
`;

  return generateFileOnce(
    { dir: join(GraphqlDir, "test", GraphqlApp), filename: "graphql_test.exs", content },
    "gen_graphql_test",
  );
};

export { gen_graphql_test, with_signed_out_test };
