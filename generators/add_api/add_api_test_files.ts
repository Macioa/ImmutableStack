/**
 * Writes the API app's test support files: ConnCase, test_helper and the error JSON test.
 *
 * @module generators/add_api/add_api_test_files
 * @example
 * ```ts
 * import { add_api_conn_case } from "@/generators/add_api/add_api_test_files";
 * add_api_conn_case(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";
import { api_paths } from "./api_paths";

const add_api_conn_case = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "conn_case.ex",
    { testDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(testDir, "support"),
    content = `defmodule ${ApiNameCamel}.ConnCase do
  @moduledoc """
  The test case for the API app's requests: a fresh conn per test. Its tests are tagged :db unless
  \`db: false\` is given.
  """
  use ExUnit.CaseTemplate

  using opts do
    db = Keyword.get(opts, :db, true)

    quote do
      if unquote(db), do: @moduletag(:db)

      import Plug.Conn
      import Phoenix.ConnTest
      alias ${ApiNameCamel}.Router.Helpers, as: Routes

      @endpoint ${ApiNameCamel}.Endpoint
    end
  end

  setup _tags do
    {:ok, conn: Phoenix.ConnTest.build_conn()}
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_conn_case");
};

const add_api_test_helper = async ({ AppDir, AppNameSnake, ApiNameSnake }: ApiAppData) => {
  const filename = "test_helper.exs",
    { testDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = testDir,
    content = `ExUnit.start(exclude: [:db])`;

  return generateFile({ filename, dir, content }, "add_api_test_helper");
};

const add_api_error_json_test = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "error_json_test.exs",
    { testDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(testDir, `${AppNameSnake}_${ApiNameSnake}`, "controllers"),
    content = `defmodule ${ApiNameCamel}.ErrorJSONTest do
  use ${ApiNameCamel}.ConnCase, async: true, db: false

  test "renders 404" do
    assert ${ApiNameCamel}.ErrorJSON.render("404.json", %{}) == %{errors: %{detail: "Not Found"}}
  end

  test "renders 500" do
    assert ${ApiNameCamel}.ErrorJSON.render("500.json", %{}) ==
             %{errors: %{detail: "Internal Server Error"}}
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_error_json_test");
};

export { add_api_conn_case, add_api_test_helper, add_api_error_json_test };
