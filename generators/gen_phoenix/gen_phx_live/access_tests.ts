/**
 * Writes an entity's access tests when its live stream has auth_tags: the stream
 * (`/sse/<entity>`) and, with an http_controller, the API (`/api/<entity>`) go through the same
 * `RequireAccess` check on the server. Tests that need no database (401 when signed out) and
 * `:db` tests (403 without the grant, through with it) are kept in separate files.
 *
 * @module generators/gen_phoenix/gen_phx_live/access_tests
 * @example
 * ```ts
 * import { gen_phx_live_access_tests } from "@/generators/gen_phoenix/gen_phx_live/access_tests";
 * await gen_phx_live_access_tests(generator);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { ImmutableGenerator, ImmutableLive } from "@/commands/immutable_gen";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";

const paths = ({ generate, name }: ImmutableGenerator) => {
  const { singleSnake } = name,
    api = generate.http_controller ? [`/api/${singleSnake}`] : [];
  return [`/sse/${singleSnake}`, ...api];
};

const list = (items: string[]) => `[${items.map((item) => JSON.stringify(item)).join(", ")}]`;

const no_db_test = (generator: ImmutableGenerator, all: string[]) => {
  const { target, name } = generator,
    { WebModule } = target,
    { singleUpperCamel } = name;

  return `defmodule ${WebModule}.${singleUpperCamel}AccessTest do
  @moduledoc """
  The live stream and the API refuse a signed-out request on the server, before any data loads.
  No database: the request carries no token, so nothing is looked up.
  """
  use ${WebModule}.ConnCase, async: true, db: false

  for path <- ${list(all)} do
    test "#{path} answers 401 without a signed-in user", %{conn: conn} do
      conn = get(conn, unquote(path))

      assert conn.halted
      assert conn.status == 401
    end
  end
end
`;
};

const db_test = (generator: ImmutableGenerator, all: string[], tag: string) => {
  const { AppData, target, name } = generator,
    { AuthRepo } = AppData,
    { WebModule } = target,
    { singleUpperCamel } = name,
    { ApiNameCamel: Auth } = AUTH_API,
    [sse, api] = all,
    apiTest = api
      ? `
  test "${api} answers 200 with the grant", %{conn: conn, user: user} do
    grant(user)

    assert conn |> signed_in(user) |> get("${api}") |> json_response(200)
  end
`
      : "";

  return `defmodule ${WebModule}.${singleUpperCamel}AccessDbTest do
  @moduledoc """
  The live stream and the API apply the same \`${tag}\` grant through
  \`${Auth}.Plugs.RequireAccess\`: 403 without it, through to the handler with it.

  The SSE stream never ends, so its test runs it in a task: through the access check, it
  waits in LiveSSE.loop for changes; refused, the task finishes with the response.
  """
  use ${WebModule}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions

  alias ${Auth}.Accounts
  alias ${Auth}.Accounts.{AccessTag, ApiToken, UserAccess}

  alias ${AuthRepo}

  setup do
    pid = Sandbox.start_owner!(AuthRepo, shared: true)
    on_exit(fn -> Sandbox.stop_owner(pid) end)
    AuthRepo.insert!(%AccessTag{name: "${tag}"}, on_conflict: :nothing)

    {:ok, user} =
      Accounts.register_user(%{
        email: "user#{System.unique_integer([:positive])}@example.com",
        password: "a valid long password"
      })

    {:ok, user: user}
  end

  defp signed_in(conn, user) do
    token = ApiToken.issue(user, Sessions.generate_session_token(user))
    put_req_header(conn, "authorization", "Bearer " <> token)
  end

  defp grant(user), do: AuthRepo.insert!(%UserAccess{user_id: user.id, tag_id: "${tag}"})

  for path <- ${list(all)} do
    test "#{path} answers 403 without the ${tag} grant", %{conn: conn, user: user} do
      conn = conn |> signed_in(user) |> get(unquote(path))

      assert conn.halted
      assert conn.status == 403
    end
  end
${apiTest}
  test "${sse} opens the stream with the grant", %{conn: conn, user: user} do
    grant(user)
    conn = signed_in(conn, user)
    stream = Task.async(fn -> get(conn, "${sse}") end)

    assert Enum.any?(1..20, fn _ -> Process.sleep(100) && streaming?(stream.pid) end)
    Task.shutdown(stream, :brutal_kill)
  end

  defp streaming?(pid),
    do: Process.info(pid, :current_function) == {:current_function, {${WebModule}.LiveSSE, :loop, 3}}
end
`;
};

const gen_phx_live_access_tests = async (generator: ImmutableGenerator) => {
  const { generate, name, target } = generator,
    { WebDir, WebLib } = target,
    { singleSnake } = name,
    { auth_tags = [] } = generate.live as ImmutableLive,
    [tag] = auth_tags,
    all = paths(generator),
    dir = join(WebDir || ".", `test/${WebLib}/access`);

  return tag
    ? Promise.all([
        generateFile(
          { dir, filename: `${singleSnake}_access_test.exs`, content: no_db_test(generator, all) },
          "gen_phx_live_access_tests",
        ),
        generateFile(
          {
            dir,
            filename: `${singleSnake}_access_db_test.exs`,
            content: db_test(generator, all, tag),
          },
          "gen_phx_live_access_tests",
        ),
      ])
    : [];
};

export { gen_phx_live_access_tests };
