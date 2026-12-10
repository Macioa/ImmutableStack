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
import { AUTH_API } from "@/generators/add_payments/payments_app_data";
import type { SecureGenerator } from "@/readers/secure_genfile";
import { contextModule } from "./gen_vault_core";
import { sampleValue } from "./gen_vault_entity";

// Atoms by convention, quoted when the name is not a plain identifier (e.g. :"billing:read")
const access_atom = (tag: string) =>
  /^[a-z_][a-zA-Z0-9_]*$/.test(tag) ? `:${tag}` : `:${JSON.stringify(tag)}`;

const webModule = ({ AppData }: SecureGenerator) => `${AppData.AppNameCamel}Web`;
const webLibDir = ({ AppData }: SecureGenerator) =>
  join(AppData.AppDir, `${AppData.AppNameSnake}_web`, "lib", `${AppData.AppNameSnake}_web`);
const webTestDir = ({ AppData }: SecureGenerator) =>
  join(AppData.AppDir, `${AppData.AppNameSnake}_web`, "test", `${AppData.AppNameSnake}_web`);

const kind_controller = (generator: SecureGenerator) => {
  const { auth_tags, generate, target, name } = generator,
    signIn = target.Api === "web" ? "" : `plug ${target.WebModule}.Plugs.ApiAuth\n  `;
  return `defmodule ${target.WebModule}.${generate.http_controller} do
  @moduledoc """
  The signed-in user's ${name.pluralSnake}: list, create and delete records, and mint the single-use
  vault tokens the vault iframe spends to reveal or write one field. Never sends a secret value.
  """
  use ${target.WebModule}, :controller

  alias ${contextModule(generator)}, as: Vault
  alias ${generator.AppData.AppNameCamel}.Vault.Tokens

  ${signIn}plug ${AUTH_API.ApiNameCamel}.Plugs.RequireAccess, [${auth_tags.map(access_atom).join(", ")}]

  @doc false
  def __auth_tags__, do: ${JSON.stringify(auth_tags)}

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

  # POST /:id/vault_token %{"action" => "reveal" | "write", "field" => field}
  def mint_token(conn, %{"id" => id, "action" => action, "field" => field})
      when action in ["reveal", "write"] do
    with true <- field in Vault.fields(),
         {:ok, record} <- Vault.authorize(user_id(conn), id) do
      json(conn, %{vault_token: Tokens.mint(user_id(conn), Vault.kind(), record.id, field, action)})
    else
      _ -> not_found(conn)
    end
  end

  def mint_token(conn, _params), do: conn |> put_status(:bad_request) |> json(%{error: "Bad request"})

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
  """
  use ${webModule(generator)}, :controller

  alias ${AppNameCamel}.Vault.{Registry, Tokens}

  def reveal(conn, _params) do
    with {:ok, claims} <- spend(conn, "reveal"),
         %{"sub" => uid, "record_id" => rid, "field" => field} = claims,
         {:ok, vault} <- context(claims),
         {:ok, secret} <- vault.get_field(uid, rid, field) do
      conn |> no_store() |> json(%{secret: secret})
    else
      _ -> unauthorized(conn)
    end
  end

  def write(conn, %{"value" => value}) when is_binary(value) and byte_size(value) > 0 do
    with {:ok, claims} <- spend(conn, "write"),
         %{"sub" => uid, "record_id" => rid, "field" => field} = claims,
         {:ok, vault} <- context(claims) do
      case vault.put_field(uid, rid, field, value) do
        :ok -> conn |> no_store() |> json(%{status: "saved"})
        {:error, %Ecto.Changeset{} = changeset} -> invalid(conn, changeset)
        _ -> unauthorized(conn)
      end
    else
      _ -> unauthorized(conn)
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

  defp unauthorized(conn), do: conn |> put_status(:unauthorized) |> json(%{error: "Unauthorized"})

  # Only the first message: the rules are the genfile's, never the value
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

  alias ${contextModule(generator)}, as: Vault
  alias ${AppNameCamel}.Vault.Tokens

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
