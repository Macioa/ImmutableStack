/**
 * Wires tenancy into a project for its tenant entities, each edit once: the repo limits tenant queries
 * to the current account, the API pipeline reads that account from the request, the routers answer a
 * request with no account as 400 JSON, and the main router gets the purge route.
 *
 * @module injectors/gen_phoenix/inject_tenant
 * @example
 * ```ts
 * import { inject_tenant } from "@/injectors/gen_phoenix/inject_tenant";
 * await inject_tenant(generator);
 * ```
 */
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";
import { AppData } from "@/readers/get_app_data";
import { mainRepoFile } from "@/utils/db_names";
import { edit_once } from "@/utils/edit_once";
import { join } from "@/utils/path";

const CALLER = "inject_tenant";

/** Only the api pipeline: a live entity's sse pipeline has the auth plug too, and may come first */
const API_AUTH =
  /pipeline[ (]+:api\)? do\n(?:(?!\n  end)[\s\S])*?plug[ (]+AuthWeb\.Plugs\.ApiAuth\)?\n/;
const API_SCOPE = /^  scope "\/api", [\w.]+ do\n\s*pipe_through[\s(]{1,3}:api\)?\n/m;
const LAST_END = /\nend\s*$/;
const ROUTER_USE = /^  use [\w.]+, :router\n/m;

const tenantQueries = (AppNameCamel: string) => `
  require Ecto.Query

  @tenant_key {__MODULE__, :account_id}
  @include_key {__MODULE__, :include_account_ids}

  @doc """
  Sets the account every tenant query in this process is limited to; nil for none.

  \`include:\` lists sub-accounts whose rows read queries may also return. Updates and deletes
  made by a query are always limited to the one account.
  """
  def put_account_id(account_id, opts \\\\ []) do
    Process.put(@tenant_key, account_id)
    Process.put(@include_key, Keyword.get(opts, :include, []))
  end

  @doc "The account this process acts in, or nil."
  def get_account_id, do: Process.get(@tenant_key)

  @impl true
  def default_options(_operation),
    do: [account_id: get_account_id(), include_account_ids: Process.get(@include_key, [])]

  @impl true
  def prepare_query(operation, query, opts) do
    cond do
      opts[:skip_account_id] || opts[:schema_migration] ->
        {query, opts}

      not tenant_query?(query) ->
        {query, opts}

      account_id = opts[:account_id] ->
        {scope(operation, query, account_id, opts[:include_account_ids] || []), opts}

      true ->
        raise ${AppNameCamel}.TenantRequiredError
    end
  end

  defp scope(:all, query, account_id, [_ | _] = included),
    do: Ecto.Query.where(query, [q], q.account_id in ^[account_id | included])

  defp scope(_operation, query, account_id, _included),
    do: Ecto.Query.where(query, account_id: ^account_id)

  defp tenant_query?(%Ecto.Query{from: %{source: {_table, schema}}})
       when is_atom(schema) and not is_nil(schema),
       do: Code.ensure_loaded?(schema) and function_exported?(schema, :__tenant__, 0)

  defp tenant_query?(_query), do: false
`;

const inject_repo = (appData: AppData) =>
  edit_once(
    mainRepoFile(appData),
    "def put_account_id",
    LAST_END,
    () => `\n${tenantQueries(appData.AppNameCamel)}end\n`,
    CALLER,
  );

const inject_account_plug = (router: string, { AppNameCamel }: AppData) =>
  edit_once(
    router,
    `${AUTH_API.ApiNameCamel}.Plugs.CurrentAccount`,
    API_AUTH,
    (auth) =>
      `${auth}    plug(${AUTH_API.ApiNameCamel}.Plugs.CurrentAccount, repo: ${AppNameCamel}.Repo)\n`,
    CALLER,
  );

/** Answers before the endpoint's error pages, which in dev would show the request (and its cookies) */
const tenantErrorHandler = (AppNameCamel: string) => `
  use Plug.ErrorHandler

  @impl Plug.ErrorHandler
  def handle_errors(conn, %{reason: %${AppNameCamel}.TenantRequiredError{message: message}}),
    do: conn |> put_resp_content_type("application/json") |> send_resp(400, Jason.encode!(%{error: message}))

  def handle_errors(conn, _error), do: conn
`;

const inject_tenant_error = (router: string, { AppNameCamel }: AppData) =>
  edit_once(
    router,
    "TenantRequiredError",
    ROUTER_USE,
    (use) => `${use}${tenantErrorHandler(AppNameCamel)}`,
    CALLER,
  );

const inject_purge_route = (router: string) =>
  edit_once(
    router,
    "TenancyController",
    API_SCOPE,
    (scope) => `${scope}    delete("/tenancy/:id", TenancyController, :delete)\n`,
    CALLER,
  );

/** The purge route is on the main web app, whichever API serves the entity */
const inject_tenant = async ({ AppData, target }: ImmutableGenerator) => {
  const { WebDir, AppNameSnake } = AppData,
    { WebDir: ApiDir, WebLib } = target,
    mainRouter = join(WebDir, `lib/${AppNameSnake}_web/router.ex`),
    apiRouter = join(ApiDir, `lib/${WebLib}/router.ex`);

  return [
    inject_repo(AppData),
    inject_account_plug(mainRouter, AppData),
    inject_account_plug(apiRouter, AppData),
    inject_tenant_error(mainRouter, AppData),
    inject_tenant_error(apiRouter, AppData),
    inject_purge_route(mainRouter),
  ].flat();
};

export { inject_account_plug, inject_tenant, inject_tenant_error };
