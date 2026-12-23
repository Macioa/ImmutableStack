/**
 * Writes the vault controllers: one per secure kind in its target API (list, create, delete and
 * vault-token minting, behind the genfile's required auth_tags), and the shared VaultIoController in
 * the main web app, the only place a value crosses the wire (to the vault iframe, with a vault token).
 *
 * @module generators/secure_gen/gen_vault_controllers
 * @example
 * ```ts
 * import { gen_vault_controllers } from "@/generators/secure_gen/gen_vault_controllers";
 * await gen_vault_controllers(secureGenerator);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile, generateFileOnce } from "@/generators/index";
import { auth_plug } from "@/generators/gen_phoenix/gen_phx_controller";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";
import type { SecureGenerator } from "@/readers/secure_genfile";
import { contextModule } from "./gen_vault_core";
import { sampleValue } from "./gen_vault_entity";

const webModule = ({ AppData }: SecureGenerator) => `${AppData.AppNameCamel}Web`;
const webLibDir = ({ AppData }: SecureGenerator) =>
  join(AppData.AppDir, `${AppData.AppNameSnake}_web`, "lib", `${AppData.AppNameSnake}_web`);
const webTestDir = ({ AppData }: SecureGenerator) =>
  join(AppData.AppDir, `${AppData.AppNameSnake}_web`, "test", `${AppData.AppNameSnake}_web`);

/** The id of the session behind this request (from the auth app's access token), so a step-up covers only the session that made it. */
const session_id = (auth: string) => `  defp session_id(conn) do
    token =
      case get_req_header(conn, "authorization") do
        ["Bearer " <> token] -> token
        _ -> conn |> fetch_cookies() |> Map.get(:cookies) |> Map.get(${auth}.UserAuth.access_cookie())
      end

    token && ${auth}.Plugs.ApiAuth.socket_id(token)
  rescue
    _ -> nil
  end
`;

const kind_controller = (generator: SecureGenerator) => {
  const { auth_tags, generate, target, name } = generator;
  return `defmodule ${target.WebModule}.${generate.http_controller} do
  @moduledoc """
  The signed-in user's ${name.pluralSnake}: list, create and delete records, and mint the single-use
  vault tokens the vault iframe spends to reveal or write one field. Never sends a secret value.

  ## Examples

      GET    /api/${name.singleSnake}_vault                  # the user's records, which fields are set
      POST   /api/${name.singleSnake}_vault                  # a new empty record
      DELETE /api/${name.singleSnake}_vault/:id
      POST   /api/${name.singleSnake}_vault/:id/vault_token  # %{"action" => "reveal", "field" => field}
  """
  use ${target.WebModule}, :controller

  alias ${contextModule(generator)}, as: Vault

  alias ${generator.AppData.AppNameCamel}.Vault.{Guard, Tokens}

  ${auth_plug(auth_tags)}
  def index(conn, _params), do: json(conn, %{data: Vault.list_for_user(user_id(conn))})

  def create(conn, _params) do
    {:ok, record} = Vault.create_for_user(user_id(conn))
    conn |> put_status(:created) |> json(%{data: %{id: record.id}})
  end

  def delete(conn, %{"id" => id}) do
    case Vault.delete_for_user(user_id(conn), id) do
      {:ok, _record} -> send_resp(conn, :no_content, "")
      _error -> not_found(conn)
    end
  end

  @doc """
  POST /:id/vault_token %{"action" => "reveal" | "write", "field" => field}. Every attempt counts
  toward the rate limit; a reveal also needs a recent step-up from this session.
  """
  def mint_token(conn, %{"id" => id, "action" => action, "field" => field})
      when action in ["reveal", "write"] do
    uid = user_id(conn)
    meta = [user: uid, kind: Vault.kind(), id: id, field: field, action: action]

    with :ok <- Guard.check(uid, "mint:" <> action),
         :ok <- step_up(conn, uid, action),
         true <- field in Vault.fields(),
         {:ok, record} <- Vault.authorize(uid, id) do
      Guard.audit(:mint, meta ++ [result: :ok])
      json(conn, %{vault_token: Tokens.mint(uid, Vault.kind(), record.id, field, action)})
    else
      reason -> refuse(conn, reason, meta)
    end
  end

  def mint_token(conn, _params), do: conn |> put_status(:bad_request) |> json(%{error: "Bad request"})

  defp step_up(conn, uid, "reveal"),
    do: if(Guard.stepped_up?(uid, session_id(conn)), do: :ok, else: {:error, :step_up_required})

  defp step_up(_conn, _uid, _action), do: :ok

${session_id(AUTH_API.ApiNameCamel)}
  defp refuse(conn, {:error, :rate_limited}, _meta),
    do: conn |> put_status(:too_many_requests) |> json(%{error: "rate_limited"})

  defp refuse(conn, {:error, :step_up_required}, meta) do
    Guard.audit(:mint, meta ++ [result: :step_up_required])
    conn |> put_status(:forbidden) |> json(%{error: "step_up_required"})
  end

  defp refuse(conn, _reason, meta) do
    Guard.audit(:mint, meta ++ [result: :not_found])
    not_found(conn)
  end

  defp user_id(conn), do: to_string(conn.assigns.current_user.id)
  defp not_found(conn), do: conn |> put_status(:not_found) |> json(%{error: "Not found"})
end
`;
};

const io_controller = (generator: SecureGenerator) => {
  const { AppNameCamel } = generator.AppData;
  return `defmodule ${webModule(generator)}.VaultIoController do
  @moduledoc """
  The vault iframe's only API: reveal or write one secret field with a single-use vault token
  (Authorization: Bearer <vault token>). Reachable cross-origin from the vault origin only (CORSPlug).

  Guard.check logs a rate-limited user itself; other refusals are logged without a user, since
  there is no trusted user to name. A validation error answers only the first message, built from
  the genfile's rules, never from the value.

  ## Examples

      POST /vault_api/reveal   # Authorization: Bearer <reveal token>  => %{"secret" => value}
      POST /vault_api/write    # Authorization: Bearer <write token>, %{"value" => value}  => %{"status" => "saved"}
  """
  use ${webModule(generator)}, :controller

  alias ${AppNameCamel}.Vault.{Guard, Registry, Tokens}

  def reveal(conn, _params) do
    with {:ok, claims} <- spend(conn, "reveal"),
         %{"sub" => uid, "record_id" => rid, "field" => field} = claims,
         :ok <- Guard.check(uid, "reveal"),
         {:ok, vault} <- context(claims),
         {:ok, secret} <- vault.get_field(uid, rid, field) do
      audit(:reveal, claims)
      conn |> no_store() |> json(%{secret: secret})
    else
      reason -> denied(conn, :reveal, reason)
    end
  end

  def write(conn, %{"value" => value}) when is_binary(value) and byte_size(value) > 0 do
    with {:ok, claims} <- spend(conn, "write"),
         %{"sub" => uid, "record_id" => rid, "field" => field} = claims,
         :ok <- Guard.check(uid, "write"),
         {:ok, vault} <- context(claims) do
      case vault.put_field(uid, rid, field, value) do
        :ok ->
          audit(:write, claims)
          conn |> no_store() |> json(%{status: "saved"})
        {:error, %Ecto.Changeset{} = changeset} -> invalid(conn, changeset)
        _ -> unauthorized(conn)
      end
    else
      reason -> denied(conn, :write, reason)
    end
  end

  def write(conn, _params), do: conn |> put_status(:bad_request) |> json(%{error: "Bad request"})

  defp spend(conn, action) do
    case get_req_header(conn, "authorization") do
      ["Bearer " <> token] -> Tokens.verify_and_consume(token, action)
      _ -> {:error, :unauthorized}
    end
  end

  defp context(%{"kind" => kind}) do
    case Registry.context(kind) do
      nil -> {:error, :unknown_kind}
      vault -> {:ok, vault}
    end
  end

  defp no_store(conn), do: put_resp_header(conn, "cache-control", "no-store")

  defp audit(event, %{"sub" => uid, "kind" => kind, "record_id" => rid, "field" => field}) do
    Guard.audit(event, user: uid, kind: kind, id: rid, field: field, result: :ok)
  end

  defp denied(conn, _event, {:error, :rate_limited}),
    do: conn |> put_status(:too_many_requests) |> json(%{error: "rate_limited"})

  defp denied(conn, event, _reason) do
    Guard.audit(event, result: :refused)
    unauthorized(conn)
  end

  defp unauthorized(conn), do: conn |> put_status(:unauthorized) |> json(%{error: "Unauthorized"})

  defp invalid(conn, changeset) do
    error =
      changeset
      |> Ecto.Changeset.traverse_errors(fn {msg, _opts} -> msg end)
      |> Enum.map(fn {field, [msg | _]} -> "#{field} #{msg}" end)
      |> List.first()

    conn |> put_status(:unprocessable_entity) |> json(%{error: error})
  end
end
`;
};

const io_controller_test = (generator: SecureGenerator) => {
  const { AppNameCamel } = generator.AppData,
    { field, sample } = sampleValue(generator),
    patterned = generator.fields.find((f) => generator.validation[f]?.pattern);
  return `defmodule ${webModule(generator)}.VaultIoController${generator.name.singleUpperCamel}Test do
  use ${webModule(generator)}.ConnCase, async: true

  alias ${AppNameCamel}.Vault.Tokens

  alias ${contextModule(generator)}, as: Vault

  setup %{conn: conn} do
    {:ok, record} = Vault.create_for_user("u1")
    %{conn: put_req_header(conn, "content-type", "application/json"), record: record}
  end

  defp bearer(conn, token), do: put_req_header(conn, "authorization", "Bearer " <> token)

  test "refuses without a vault token", %{conn: conn} do
    assert conn |> post("/vault_api/reveal") |> json_response(401)
  end
${
  sample
    ? `
  test "writes then reveals with single-use tokens", %{conn: conn, record: record} do
    write = Tokens.mint("u1", Vault.kind(), record.id, "${field}", "write")
    body = Jason.encode!(%{value: "${sample}"})
    assert %{"status" => "saved"} = conn |> bearer(write) |> post("/vault_api/write", body) |> json_response(200)
    assert conn |> bearer(write) |> post("/vault_api/write", body) |> json_response(401)

    reveal = Tokens.mint("u1", Vault.kind(), record.id, "${field}", "reveal")
    assert %{"secret" => "${sample}"} = conn |> bearer(reveal) |> post("/vault_api/reveal") |> json_response(200)
    assert conn |> bearer(reveal) |> post("/vault_api/reveal") |> json_response(401)
  end
`
    : ""
}
${
  patterned
    ? `
  test "the server checks the genfile rules again", %{conn: conn, record: record} do
    token = Tokens.mint("u1", Vault.kind(), record.id, "${patterned}", "write")
    assert %{"error" => _} = conn |> bearer(token) |> post("/vault_api/write", Jason.encode!(%{value: "!"})) |> json_response(422)
  end
`
    : ""
}
  test "a reveal token cannot write", %{conn: conn, record: record} do
    token = Tokens.mint("u1", Vault.kind(), record.id, "${field}", "reveal")
    assert conn |> bearer(token) |> post("/vault_api/write", Jason.encode!(%{value: "x"})) |> json_response(401)
  end
end
`;
};

/**
 * Re-authentication before a reveal, through the auth app's own password check or an Ithibati
 * passkey assertion (which issues no session). The grant lives in the cluster-wide TokenStore.
 */
const step_up_controller = (generator: SecureGenerator) => {
  const { AppNameCamel } = generator.AppData,
    auth = AUTH_API.ApiNameCamel;
  return `defmodule ${webModule(generator)}.VaultStepUpController do
  @moduledoc """
  Step-up before a reveal: the signed-in user proves it is them again, with their password or a
  passkey, and may mint reveal tokens for a few minutes (Vault.Guard). A stolen session alone
  cannot reveal a secret. Refusals answer 403, not 401, so the UI does not sign the user out.

  Passkeys are bound to the auth app's host; its handler adds the trusted UI origins.

  ## Examples

      GET  /api/vault/step_up             # whether this session has stepped up
      POST /api/vault/step_up/password    # %{"password" => password}
      POST /api/vault/step_up/challenge   # a passkey challenge
      POST /api/vault/step_up/passkey     # %{"credential" => assertion}
  """
  use ${webModule(generator)}, :controller

  alias Ithibati.Identity.Passkeys

  alias ${AppNameCamel}.Vault.{Guard, TokenStore}

  @challenge_seconds 120

  def status(conn, _params),
    do: json(conn, %{stepped_up: Guard.stepped_up?(user_id(conn), session_id(conn))})

  @doc "POST with a password param: grants a step-up when it is this user's password."
  def password(conn, %{"password" => password}) when is_binary(password) do
    uid = user_id(conn)

    with :ok <- Guard.check(uid, "step_up"),
         %{id: id} <- ${auth}.Accounts.get_user_by_email_and_password(conn.assigns.current_user.email, password),
         true <- to_string(id) == uid do
      granted(conn, :password)
    else
      reason -> refused(conn, :password, reason)
    end
  end

  def password(conn, _params), do: refused(conn, :password, :bad_request)

  @doc "POST: options for navigator.credentials.get. The challenge stays server-side and is used once."
  def challenge(conn, _params) do
    {rp_id, origin} = relying_party(conn)

    case Passkeys.authentication_challenge(rp_id, origin, user_verification: "required") do
      {:ok, challenge} ->
        TokenStore.stash({:step_up_challenge, user_id(conn)}, challenge, @challenge_seconds)
        json(conn, Passkeys.authentication_options(challenge))

      {:error, reason} ->
        conn |> put_status(:forbidden) |> json(%{error: to_string(reason)})
    end
  end

  @doc "POST with a credential param (credential.toJSON()): grants a step-up when it is one of this user's passkeys."
  def passkey(conn, %{"credential" => %{} = credential}) do
    uid = user_id(conn)

    with :ok <- Guard.check(uid, "step_up"),
         {:ok, challenge} <- TokenStore.take({:step_up_challenge, uid}),
         {:ok, %{id: id}} <- Passkeys.verify_authentication(credential, challenge),
         true <- to_string(id) == uid do
      granted(conn, :passkey)
    else
      reason -> refused(conn, :passkey, reason)
    end
  end

  def passkey(conn, _params), do: refused(conn, :passkey, :bad_request)

  defp granted(conn, method) do
    Guard.grant_step_up(user_id(conn), session_id(conn))
    Guard.audit(:step_up, user: user_id(conn), method: method, result: :ok)
    json(conn, %{stepped_up: true})
  end

  defp refused(conn, _method, {:error, :rate_limited}),
    do: conn |> put_status(:too_many_requests) |> json(%{error: "rate_limited"})

  defp refused(conn, method, _reason) do
    Guard.audit(:step_up, user: user_id(conn), method: method, result: :refused)
    conn |> put_status(:forbidden) |> json(%{error: "step_up_failed"})
  end

  defp relying_party(conn) do
    url = ${auth}.Endpoint.struct_url()
    ${auth}.Passkeys.relying_party(conn, {url.host, URI.to_string(url)})
  end

  defp user_id(conn), do: to_string(conn.assigns.current_user.id)

${session_id(auth)}end
`;
};

const gen_vault_controllers = async (generator: SecureGenerator) => {
  const { target, generate, name } = generator,
    caller = "gen_vault_controllers",
    snake = generate.http_controller.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return Promise.all([
    generateFile(
      {
        dir: join(target.WebDir, "lib", target.WebLib, "controllers"),
        filename: `${snake}.ex`,
        content: kind_controller(generator),
      },
      caller,
    ),
    generateFile(
      {
        dir: join(webLibDir(generator), "controllers"),
        filename: "vault_io_controller.ex",
        content: io_controller(generator),
      },
      caller,
    ),
    generateFile(
      {
        dir: join(webLibDir(generator), "controllers"),
        filename: "vault_step_up_controller.ex",
        content: step_up_controller(generator),
      },
      caller,
    ),
    generate.test
      ? generateFileOnce(
          {
            dir: join(webTestDir(generator), "controllers"),
            filename: `vault_io_${name.singleSnake}_test.exs`,
            content: io_controller_test(generator),
          },
          caller,
        )
      : [],
  ]);
};

export { gen_vault_controllers, webLibDir, webModule };
