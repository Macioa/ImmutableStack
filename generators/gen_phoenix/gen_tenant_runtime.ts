/**
 * Writes the modules a project's first tenant entity needs, each once: the Tenancy module, the error for
 * a query with no account, the purge task and the endpoint that purges a deleted account's rows.
 *
 * @module generators/gen_phoenix/gen_tenant_runtime
 * @example
 * ```ts
 * import { gen_tenant_runtime } from "@/generators/gen_phoenix/gen_tenant_runtime";
 * await gen_tenant_runtime(generator);
 * ```
 */
import { dirname } from "path";
import { join } from "@/utils/path";
import { generateFileOnce } from "..";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { AppData } from "@/readers/get_app_data";
import { AUTH_API } from "../add_payments/payments_app_data";
import { mainRepoFile } from "@/utils/db_names";

const { ApiNameCamel: auth } = AUTH_API;

/** Lists the tenant schemas and purges an account */
const gen_tenancy = ({ LibDir, AppNameSnake, AppNameCamel }: AppData) => {
  const content = `defmodule ${AppNameCamel}.Tenancy do
  @moduledoc """
  Tenant entities: the ones generated with \`tenant: true\`, whose rows each belong to one account.

  \`${AppNameCamel}.Repo\` limits every query of a tenant schema to the current account, and raises
  \`${AppNameCamel}.TenantRequiredError\` when there is none. Requests get it from the account claim
  signed into their access token (\`${auth}.Plugs.CurrentAccount\`). Set it yourself in any other process:

      ${AppNameCamel}.Repo.put_account_id(socket.assigns.account_id)

  Only the query's main table is limited. The repo does not cover joined tables, subqueries,
  queries on a table name, raw SQL, \`insert_all\`, or a row written without the schema's
  changeset: give those their \`account_id\` yourself. A task starts with no account. Pass
  \`skip_account_id: true\` to read across accounts on purpose.

  Rows live in another database than accounts, so deleting an account deletes none of them. The
  UI calls \`DELETE /api/tenancy/:id\` afterwards; anything else runs \`mix ${AppNameSnake}.purge_account\`.

  ## Examples

      ${AppNameCamel}.Tenancy.tenant_schemas()
      ${AppNameCamel}.Tenancy.purge_account(account_id)
      # => %{${AppNameCamel}.Post => 12}
  """
  import Ecto.Query

  alias ${AppNameCamel}.Repo

  @doc "Every schema whose rows belong to an account."
  def tenant_schemas do
    :${AppNameSnake}
    |> Application.spec(:modules)
    |> Enum.filter(&(Code.ensure_loaded?(&1) and function_exported?(&1, :__tenant__, 0)))
  end

  @typedoc "Rows deleted per tenant schema, keyed by the schema's module name."
  @type purge_counts :: %{optional(String.t()) => non_neg_integer()}

  @doc "Purges the account's rows and answers the counts as the API's data envelope."
  @spec purged(Ecto.UUID.t()) :: %{data: purge_counts()}
  def purged(account_id),
    do: %{data: Map.new(purge_account(account_id), fn {schema, count} -> {inspect(schema), count} end)}

  @doc "Deletes the account's rows in every tenant schema. Returns \`%{schema => count}\`."
  @spec purge_account(Ecto.UUID.t()) :: %{optional(module()) => non_neg_integer()}
  def purge_account(account_id) do
    Map.new(tenant_schemas(), fn schema ->
      {count, _} =
        Repo.delete_all(from(s in schema, where: s.account_id == ^account_id),
          skip_account_id: true
        )

      {schema, count}
    end)
  end
end
`;

  return generateFileOnce(
    {
      dir: join(LibDir, `lib/${AppNameSnake}`),
      filename: "tenancy.ex",
      content,
    },
    "gen_tenant_runtime",
  );
};

/** Raised by the repo, so it lives beside it */
const gen_tenant_error = (appData: AppData) => {
  const { AppNameCamel } = appData,
    content = `defmodule ${AppNameCamel}.TenantRequiredError do
  @moduledoc """
  Raised when a tenant entity is queried with no current account. A request answers 400.

  ## Examples

      raise ${AppNameCamel}.TenantRequiredError
  """
  defexception message: "An account is required for this request", plug_status: 400
end
`;

  return generateFileOnce(
    {
      dir: dirname(mainRepoFile(appData)),
      filename: "tenant_required_error.ex",
      content,
    },
    "gen_tenant_runtime",
  );
};

/** mix <app>.purge_account */
const gen_purge_task = ({ LibDir, AppNameSnake, AppNameCamel }: AppData) => {
  const content = `defmodule Mix.Tasks.${AppNameCamel}.PurgeAccount do
  @shortdoc "Deletes every row that belongs to an account"
  @moduledoc """
  Deletes the rows of an account in every tenant entity. Run it after deleting an account
  outside the UI.

  ## Examples

      mix ${AppNameSnake}.purge_account 601d74e4-a8d3-4b6e-8365-eddb4c893327
  """
  use Mix.Task

  @requirements ["app.start"]

  @doc "Purges the account and prints how many rows each entity lost."
  @impl true
  def run([id]) do
    case Ecto.UUID.cast(id) do
      {:ok, id} -> id |> ${AppNameCamel}.Tenancy.purge_account() |> Enum.each(&print/1)
      :error -> Mix.raise("#{id} is not an account id")
    end
  end

  def run(_args), do: Mix.raise("Usage: mix ${AppNameSnake}.purge_account ID")

  defp print({schema, count}), do: Mix.shell().info("#{inspect(schema)}: #{count}")
end
`;

  return generateFileOnce(
    {
      dir: join(LibDir, "lib/mix/tasks"),
      filename: `${AppNameSnake}.purge_account.ex`,
      content,
    },
    "gen_tenant_runtime",
  );
};

/** DELETE /api/tenancy/:id on the main web app, which the UI calls after it deletes an account */
const gen_tenancy_controller = ({
  WebDir,
  AppNameSnake,
  AppNameCamel,
}: AppData) => {
  const content = `defmodule ${AppNameCamel}Web.TenancyController do
  @moduledoc """
  Purges the rows of a deleted account. An account that still exists answers 409, so no one can
  empty a live one.

  ## Examples

      delete("/tenancy/:id", TenancyController, :delete)
  """
  use ${AppNameCamel}Web, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${AppNameCamel}.Tenancy
  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  alias ${auth}.Accounts

  @doc "DELETE /api/tenancy/:id: deletes the rows of an account that no longer exists."
  @auth :user
  def delete(conn, %{"id" => id}) do
    case Ecto.UUID.cast(id) do
      {:ok, id} -> purge(conn, id, Accounts.account_exists?(id))
      :error -> conn |> put_status(:bad_request) |> json(ErrorBody.error("Invalid account"))
    end
  end

  defp purge(conn, _id, true),
    do: conn |> put_status(:conflict) |> json(ErrorBody.error("account_exists"))

  defp purge(conn, id, false), do: json(conn, Tenancy.purged(id))
end
`;

  return generateFileOnce(
    {
      dir: join(WebDir, `lib/${AppNameSnake}_web/controllers`),
      filename: "tenancy_controller.ex",
      content,
    },
    "gen_tenant_runtime",
  );
};

/** Requests through the main web app, so a router that ignores the token's account claim fails here */
const gen_tenancy_test = ({ WebDir, AppNameSnake, AppNameCamel }: AppData) => {
  const content = `defmodule ${AppNameCamel}Web.TenancyTest do
  use ${AppNameCamel}Web.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions

  alias ${AppNameCamel}.Repo

  alias ${auth}.Accounts
  alias ${auth}.Accounts.ApiToken
  alias ${auth}.Accounts.SessionRotation

  setup do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    user = user()
    {:ok, parent} = Accounts.create_account(user, %{name: "Parent"})
    {:ok, child} = Accounts.create_account(user, %{name: "Child", parent_account_id: parent.id})
    {:ok, user: user, parent: parent, child: child}
  end

  defp user do
    {:ok, user} =
      Accounts.register_user(%{
        email: "user#{System.unique_integer([:positive])}@example.com",
        password: "a valid long password"
      })

    user
  end

  defp purge(user, id, claims \\\\ %{}, headers \\\\ []) do
    token = ApiToken.issue(user, Sessions.generate_session_token(user), DateTime.utc_now(), claims)

    [{"authorization", "Bearer " <> token} | headers]
    |> Enum.reduce(build_conn(), fn {name, value}, conn -> put_req_header(conn, name, value) end)
    |> delete("/api/tenancy/#{id}")
  end

  defp account(id), do: %{"account_id" => id, "scope" => "self"}

  test "a request acts in the account its token was signed for", %{user: user, child: child} do
    conn = purge(user, child.id, account(child.id))
    assert conn.assigns.current_account_id == child.id
    assert Repo.get_account_id() == child.id

    refute Map.has_key?(purge(user, child.id).assigns, :current_account_id)
    assert Repo.get_account_id() == nil
  end

  test "account headers from the client are ignored", %{user: user, child: child} do
    conn = purge(user, child.id, %{}, [{"x-account-id", child.id}, {"x-account-scope", "subtree"}])
    refute Map.has_key?(conn.assigns, :current_account_id)
  end

  test "a token is signed for the session's account only for its members", %{user: user, parent: parent} do
    session = Sessions.generate_session_token(user)
    assert ApiToken.account_claims(user(), account(parent.id)) == %{}
    assert ApiToken.account_claims(user, %{"account_id" => "nope"}) == %{}
    :ok = SessionRotation.select_account(session, user, parent.id, "self")
    assert %{access_token: token} = ApiToken.grant(session)
    assert ApiToken.account_from_token(token) == {parent.id, "self"}

    other = user()
    other_session = Sessions.generate_session_token(other)
    :ok = SessionRotation.select_account(other_session, other, parent.id, "self")
    assert %{access_token: unsigned} = ApiToken.grant(other_session)
    refute ApiToken.account_from_token(unsigned) == {parent.id, "self"}
  end

  test "a claim for an account the user left is refused", %{parent: parent} do
    assert user() |> purge(parent.id, account(parent.id)) |> json_response(403)
  end

  test "only a deleted account is purged", %{user: user, child: child} do
    assert %{"error" => "account_exists"} = user |> purge(child.id) |> json_response(409)
    {:ok, _} = Accounts.delete_account(child)
    assert %{"data" => counts} = user |> purge(child.id) |> json_response(200)
    assert map_size(counts) == length(${AppNameCamel}.Tenancy.tenant_schemas())
  end
end
`;

  return generateFileOnce(
    {
      dir: join(WebDir, `test/${AppNameSnake}_web`),
      filename: "tenancy_test.exs",
      content,
    },
    "gen_tenant_runtime",
  );
};

const gen_tenant_runtime = async ({ AppData }: ImmutableGenerator) =>
  (
    await Promise.all([
      gen_tenancy(AppData),
      gen_tenant_error(AppData),
      gen_purge_task(AppData),
      gen_tenancy_controller(AppData),
      gen_tenancy_test(AppData),
    ])
  ).flat();

export { gen_tenant_runtime };
