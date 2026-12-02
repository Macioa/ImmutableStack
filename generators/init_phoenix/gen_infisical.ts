import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

// Native Infisical key pull (no CLI): config/runtime.exs fills blank external service keys on start
type Names = Pick<AppData, "AppNameCamel" | "AppNameSnake">;

const configProvider = ({ AppNameCamel, AppNameSnake }: Names) => `defmodule ${AppNameCamel}.Infisical.ConfigProvider do
  @moduledoc """
  Fills blank external service keys from Infisical before the app starts.

  Every key listed in config/<env>/external_service_keys/*.exs (except infisical.exs, which
  only holds connection settings) is read from Infisical as <GROUP>_<KEY>, e.g. email.api_key
  -> EMAIL_API_KEY. A value written in a keys file still wins. Pulled values live only in the
  application env in memory: nothing is written to disk.

  Auth: in :dev, a saved browser session, or the Infisical login page opens automatically.
  Elsewhere, universal auth from INFISICAL_CLIENT_ID / INFISICAL_CLIENT_SECRET /
  INFISICAL_PROJECT_ID, injected by the host (Docker Compose, Kubernetes, Fly.io, ECS...).

  config/runtime.exs calls \`pull_keys/2\` in every env, so \`mix phx.server\` and \`mix release\`
  run the same code. It also works as a release \`Config.Provider\`, but runtime.exs runs before
  release providers, so the call stays in runtime.exs where the keys are read.
  """
  @behaviour Config.Provider

  alias ${AppNameCamel}.Infisical.{Api, BrowserLogin}

  @impl true
  def init(opts), do: opts

  @impl true
  def load(config, opts) do
    app = Keyword.fetch!(opts, :app)
    keys = config |> Keyword.get(app, []) |> Keyword.get(:keys, [])
    infisical = config |> Keyword.get(app, []) |> Keyword.get(:infisical, [])
    Config.Reader.merge(config, [{app, [keys: fill(keys, infisical, opts[:env])]}])
  end

  @doc "Returns the app's :keys with blanks filled from Infisical."
  def pull_keys(app, env) do
    fill(Application.get_env(app, :keys, []), Application.get_env(app, :infisical, []), env)
  end

  defp fill([], _infisical, _env), do: []

  defp fill(keys, infisical, env) do
    case blank_names(keys) do
      [] ->
        keys

      wanted ->
        keys |> merge(fetch(settings(infisical, env), env)) |> tap(&warn_missing(&1, wanted))
    end
  end

  # Runtime env vars win over the values baked in at build time
  defp settings(infisical, env) do
    %{
      base_url:
        System.get_env("INFISICAL_API_URL") || infisical[:base_url] || "https://app.infisical.com",
      project_id: System.get_env("INFISICAL_PROJECT_ID") || infisical[:project_id],
      environment:
        System.get_env("INFISICAL_ENVIRONMENT") || infisical[:environment] || to_string(env),
      client_id: System.get_env("INFISICAL_CLIENT_ID"),
      client_secret: System.get_env("INFISICAL_CLIENT_SECRET")
    }
  end

  defp fetch(%{project_id: blank} = _s, _env) when blank in [nil, ""],
    do: skip("INFISICAL_PROJECT_ID is not set")

  defp fetch(settings, env) do
    {:ok, _} = Application.ensure_all_started(:req)

    with {:ok, token} <- token(settings, env),
         {:ok, secrets} <- secrets(settings, token, env) do
      secrets
    else
      {:error, reason} -> skip(reason)
    end
  end

  # A dev session that expired gets one fresh browser login
  defp secrets(settings, token, :dev) do
    with {:error, :unauthorized} <- Api.secrets(settings, token),
         {:ok, fresh} <- BrowserLogin.login(settings),
         do: Api.secrets(settings, fresh)
  end

  defp secrets(settings, token, _env), do: Api.secrets(settings, token)

  defp token(settings, :dev), do: BrowserLogin.token(settings)

  defp token(%{client_id: id, client_secret: secret}, _env)
       when id in [nil, ""] or secret in [nil, ""],
       do: {:error, "INFISICAL_CLIENT_ID / INFISICAL_CLIENT_SECRET are not set"}

  defp token(settings, _env), do: Api.universal_auth(settings)

  defp merge(keys, secrets) do
    for {category, groups} <- keys do
      {category,
       for {group, values} <- groups do
         {group,
          for({name, value} <- values, do: {name, pick(value, secrets, env_name(group, name))})}
       end}
    end
  end

  defp pick(value, secrets, name) when value in ["", nil], do: Map.get(secrets, name, value)
  defp pick(value, _secrets, _name), do: value

  defp blank_names(keys) do
    for {_category, groups} <- keys,
        {group, values} <- groups,
        {name, value} <- values,
        value in ["", nil],
        do: env_name(group, name)
  end

  defp warn_missing(keys, wanted) do
    keys
    |> blank_names()
    |> Enum.filter(&(&1 in wanted))
    |> Enum.each(&IO.puts(:stderr, "[infisical] warning: #{&1} is not in Infisical, skipped"))
  end

  defp env_name(group, name), do: String.upcase("#{group}_#{name}")

  defp skip(reason) do
    IO.puts(:stderr, "[infisical] warning: keys not pulled: #{reason}")
    %{}
  end
end
`;

const api = ({ AppNameCamel, AppNameSnake }: Names) => `defmodule ${AppNameCamel}.Infisical.Api do
  @moduledoc "Infisical REST calls: universal auth login and raw secrets."

  @doc "Machine identity login. Returns {:ok, access_token}."
  def universal_auth(%{base_url: base, client_id: id, client_secret: secret}) do
    "#{base}/api/v1/auth/universal-auth/login"
    |> Req.post(json: %{clientId: id, clientSecret: secret}, retry: false)
    |> case do
      {:ok, %{status: 200, body: %{"accessToken" => token}}} -> {:ok, token}
      other -> {:error, "universal auth failed: #{describe(other)}"}
    end
  end

  @doc "All secrets of the project environment (recursive), as %{name => value}."
  def secrets(%{base_url: base, project_id: project, environment: env}, token) do
    "#{base}/api/v3/secrets/raw"
    |> Req.get(
      auth: {:bearer, token},
      params: [workspaceId: project, environment: env, secretPath: "/", recursive: true],
      retry: false
    )
    |> case do
      {:ok, %{status: 200, body: %{"secrets" => list}}} ->
        {:ok, Map.new(list, &{&1["secretKey"], &1["secretValue"]})}

      {:ok, %{status: status}} when status in [401, 403] ->
        {:error, :unauthorized}

      other ->
        {:error, "secrets fetch failed: #{describe(other)}"}
    end
  end

  defp describe({:ok, %{status: status, body: body}}), do: "HTTP #{status} #{inspect(body)}"
  defp describe({:error, error}), do: Exception.message(error)
end
`;

const browserLogin = ({ AppNameCamel, AppNameSnake }: Names) => `defmodule ${AppNameCamel}.Infisical.BrowserLogin do
  @moduledoc """
  Dev login without the Infisical CLI: opens <base_url>/login?callback_port=<port> and waits
  for the Infisical web app to POST the session back to a one-shot listener on 127.0.0.1.

  The session token (not any secret) is saved in the user's home dir so later starts reuse it
  until it expires. Delete the file to log out.
  """
  @timeout :timer.minutes(5)

  @doc "The saved session token, or a fresh browser login when there is none."
  def token(settings) do
    case saved_token() do
      nil -> login(settings)
      token -> {:ok, token}
    end
  end

  @doc "Opens the Infisical login page and waits for the session. Returns {:ok, token}."
  def login(%{base_url: base}) do
    {:ok, socket} =
      :gen_tcp.listen(0, [
        :binary,
        ip: {127, 0, 0, 1},
        packet: :http_bin,
        active: false,
        reuseaddr: true
      ])

    {:ok, port} = :inet.port(socket)
    url = "#{base}/login?callback_port=#{port}"
    IO.puts("[infisical] Log in to Infisical in your browser: #{url}")
    open_browser(url)

    socket
    |> accept(base, System.monotonic_time(:millisecond) + @timeout)
    |> tap(fn _ -> :gen_tcp.close(socket) end)
    |> case do
      {:ok, token} -> {:ok, save_token(token)}
      error -> error
    end
  end

  # One request per connection: answer CORS preflights until the POST with the session arrives
  defp accept(socket, base, deadline) do
    with left when left > 0 <- deadline - System.monotonic_time(:millisecond),
         {:ok, conn} <- :gen_tcp.accept(socket, left) do
      conn
      |> handle(base)
      |> tap(fn _ -> :gen_tcp.close(conn) end)
      |> next(socket, base, deadline)
    else
      _ -> {:error, "browser login timed out"}
    end
  end

  defp next({:ok, _token} = done, _socket, _base, _deadline), do: done
  defp next(:continue, socket, base, deadline), do: accept(socket, base, deadline)

  defp handle(conn, base) do
    {method, headers} = read_request(conn)

    case method do
      :POST ->
        body = read_body(conn, headers)
        reply(conn, base, 200)
        body |> Jason.decode() |> session_token()

      _ ->
        reply(conn, base, 204)
        :continue
    end
  end

  defp session_token({:ok, %{"JTWToken" => token}}) when is_binary(token), do: {:ok, token}
  defp session_token(_), do: :continue

  defp read_request(conn) do
    {:ok, {:http_request, method, _path, _version}} = :gen_tcp.recv(conn, 0, 10_000)
    {method, read_headers(conn, %{})}
  end

  defp read_headers(conn, acc) do
    case :gen_tcp.recv(conn, 0, 10_000) do
      {:ok, {:http_header, _, name, _, value}} ->
        read_headers(conn, Map.put(acc, to_string(name), value))

      _ ->
        acc
    end
  end

  defp read_body(conn, headers) do
    length = headers |> Map.get("Content-Length", "0") |> String.to_integer()
    :ok = :inet.setopts(conn, packet: :raw)
    if length > 0, do: conn |> :gen_tcp.recv(length, 10_000) |> elem(1), else: ""
  end

  defp reply(conn, base, status) do
    :gen_tcp.send(conn, [
      "HTTP/1.1 #{status} OK\\r\\n",
      "Access-Control-Allow-Origin: #{base}\\r\\n",
      "Access-Control-Allow-Credentials: true\\r\\n",
      "Access-Control-Allow-Methods: POST, OPTIONS\\r\\n",
      "Access-Control-Allow-Headers: Content-Type, Authorization\\r\\n",
      "Access-Control-Allow-Private-Network: true\\r\\n",
      "Content-Length: 0\\r\\nConnection: close\\r\\n\\r\\n"
    ])
  end

  defp open_browser(url) do
    {cmd, args} =
      case :os.type() do
        {:win32, _} -> {"cmd", ["/c", "start", "", url]}
        {:unix, :darwin} -> {"open", [url]}
        _ -> {"xdg-open", [url]}
      end

    System.cmd(cmd, args, stderr_to_stdout: true)
  rescue
    _ -> :ok
  end

  defp session_file, do: Path.join([System.user_home!(), ".${AppNameSnake}", "infisical_session"])

  defp saved_token do
    case File.read(session_file()) do
      {:ok, token} -> String.trim(token)
      _ -> nil
    end
  end

  defp save_token(token) do
    File.mkdir_p!(Path.dirname(session_file()))
    File.write!(session_file(), token)
    File.chmod(session_file(), 0o600)
    token
  end
end
`;

const FILES: [string, (names: Names) => string][] = [
  ["config_provider.ex", configProvider],
  ["api.ex", api],
  ["browser_login.ex", browserLogin],
];

const gen_infisical = (appData: AppData) =>
  Promise.all(
    FILES.map(([filename, content]) =>
      generateFile(
        { dir: join(appData.LibDir, "lib", appData.AppNameSnake, "infisical"), filename, content: content(appData) },
        "gen_infisical"
      )
    )
  );

export { gen_infisical };
