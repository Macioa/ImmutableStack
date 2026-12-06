/**
 * Writes the native Infisical integration (no CLI): a config provider that fills blank external service keys and connection settings on start, and mix infisical.add_local_keys to push local values up.
 *
 * @module generators/init_phoenix/gen_infisical
 * @example
 * ```ts
 * import { gen_infisical } from "@/generators/init_phoenix/gen_infisical";
 * await gen_infisical(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

// Native Infisical pull (no CLI): config/runtime.exs fills blank external service keys and
// connection settings on start, and mix infisical.add_local_keys pushes local values up
type Names = Pick<AppData, "AppNameCamel" | "AppNameSnake">;

const configProvider = ({
  AppNameCamel,
  AppNameSnake: _AppNameSnake,
}: Names) => `defmodule ${AppNameCamel}.Infisical.ConfigProvider do
  @moduledoc """
  Fills blank external service keys and connection settings from Infisical before the app starts.

  Every key listed in config/<env>/external_service_keys/*.exs (\`:keys\`) and every setting in
  config/<env>/connections/*.exs (\`:connections\`, except infisical.exs, which holds Infisical's
  own connection) is read from Infisical as <GROUP>_<KEY>, e.g. email.api_key -> EMAIL_API_KEY,
  auth_database.host -> AUTH_DATABASE_HOST. Both are filled from one pull. A value written in a
  file still wins. Pulled values live only in the application env in memory: nothing is written
  to disk.

  Auth: in :dev, a saved browser session, or the Infisical login page opens automatically.
  Elsewhere, universal auth from INFISICAL_CLIENT_ID / INFISICAL_CLIENT_SECRET /
  INFISICAL_PROJECT_ID, injected by the host (Docker Compose, Kubernetes, Fly.io, ECS...).

  config/runtime.exs calls \`pull/2\` in every env, so \`mix phx.server\` and \`mix release\`
  run the same code. It also works as a release \`Config.Provider\`, but runtime.exs runs before
  release providers, so the call stays in runtime.exs where the keys are read.

  ## Examples

      # config/runtime.exs or a release's config_providers
      config_providers: [{${AppNameCamel}.Infisical.ConfigProvider, []}]
  """
  @behaviour Config.Provider

  # The app env roots filled from Infisical, each shaped <type>: [<group>: [<key>: value]]
  @roots [:keys, :connections]

  alias ${AppNameCamel}.Infisical.{Api, BrowserLogin, Project}

  @impl true
  def init(opts), do: opts

  @impl true
  def load(config, opts) do
    app = Keyword.fetch!(opts, :app)
    app_config = Keyword.get(config, app, [])
    roots = Keyword.take(app_config, @roots)
    infisical = Keyword.get(app_config, :infisical, [])
    Config.Reader.merge(config, [{app, fill(roots, infisical, app, opts[:env])}])
  end

  @doc "Returns the app's :keys and :connections, as a keyword list, with blanks filled from Infisical."
  def pull(app, env) do
    roots = for root <- @roots, do: {root, Application.get_env(app, root, [])}
    fill(roots, Application.get_env(app, :infisical, []), app, env)
  end

  # Blank keys pull and warn when missing. Blank connections are optional: filled by any pull,
  # but alone they pull only with a machine login, so nothing changes when none is set up
  defp fill(roots, infisical, app, env) do
    settings = settings(infisical, app, env)
    wanted = roots |> Keyword.take([:keys]) |> blank_names()

    case pull?(env) and (wanted != [] or connections_pull?(roots, settings)) do
      false ->
        roots

      true ->
        secrets = fetch(settings, env)

        roots
        |> Enum.map(fn {root, tree} -> {root, merge(tree, secrets)} end)
        |> tap(&warn_missing(&1, wanted))
    end
  end

  defp connections_pull?(roots, %{client_id: id, client_secret: secret}),
    do: id not in [nil, ""] and secret not in [nil, ""] and blank_names(Keyword.drop(roots, [:keys])) != []

  # Dev pulls only for the server (mix phx.server sets :serve_endpoints), so mix tasks
  # such as ecto.migrate never open the login page
  defp pull?(:dev), do: Application.get_env(:phoenix, :serve_endpoints, false)
  defp pull?(_env), do: true

  @doc "Connection settings; runtime env vars win over the values baked in at build time."
  def settings(infisical, app, env) do
    %{
      app: app,
      base_url:
        System.get_env("INFISICAL_API_URL") || infisical[:base_url] || "https://app.infisical.com",
      project_id: System.get_env("INFISICAL_PROJECT_ID") || infisical[:project_id],
      environment:
        System.get_env("INFISICAL_ENVIRONMENT") || infisical[:environment] || to_string(env),
      client_id: System.get_env("INFISICAL_CLIENT_ID"),
      client_secret: System.get_env("INFISICAL_CLIENT_SECRET")
    }
  end

  defp fetch(settings, env) do
    {:ok, _} = Application.ensure_all_started(:req)

    case fetch_secrets(settings, env) do
      {:ok, secrets} -> secrets
      {:error, reason} -> skip(reason)
    end
  rescue
    # Never let a key pull stop the server from starting
    error -> skip(Exception.message(error))
  end

  # Dev: browser session, project found or created on first run; an expired session logs in once more
  defp fetch_secrets(settings, :dev) do
    with {:ok, token} <- BrowserLogin.token(settings),
         {:error, :unauthorized} <- dev_secrets(settings, token),
         {:ok, fresh} <- BrowserLogin.login(settings),
         do: dev_secrets(settings, fresh)
  end

  defp fetch_secrets(%{project_id: blank}, _env) when blank in [nil, ""],
    do: {:error, "INFISICAL_PROJECT_ID is not set"}

  defp fetch_secrets(%{client_id: id, client_secret: secret}, _env)
       when id in [nil, ""] or secret in [nil, ""],
       do: {:error, "INFISICAL_CLIENT_ID / INFISICAL_CLIENT_SECRET are not set"}

  defp fetch_secrets(settings, _env) do
    with {:ok, token} <- Api.universal_auth(settings), do: Api.secrets(settings, token)
  end

  defp dev_secrets(settings, token) do
    with {:ok, project_id} <- Project.ensure(settings, token),
         do: Api.secrets(%{settings | project_id: project_id}, token)
  end

  defp merge(tree, secrets) do
    for {category, groups} <- tree do
      {category,
       for {group, values} <- groups do
         {group,
          for({name, value} <- values, do: {name, pick(value, secrets, env_name(group, name))})}
       end}
    end
  end

  defp pick(value, secrets, name) when value in ["", nil], do: Map.get(secrets, name, value)
  defp pick(value, _secrets, _name), do: value

  defp blank_names(roots) do
    for {_root, tree} <- roots,
        {_category, groups} <- tree,
        {group, values} <- groups,
        {name, value} <- values,
        value in ["", nil],
        do: env_name(group, name)
  end

  defp warn_missing(roots, wanted) do
    roots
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

const api = ({
  AppNameCamel,
  AppNameSnake: _AppNameSnake,
}: Names) => `defmodule ${AppNameCamel}.Infisical.Api do
  @moduledoc """
  Infisical REST calls: universal auth login and raw secrets.

  ## Examples

      {:ok, token} = ${AppNameCamel}.Infisical.Api.universal_auth(%{base_url: url, client_id: id, client_secret: secret})
  """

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

  @doc "Projects the user can see, as [%{\\"id\\" => _, \\"name\\" => _, \\"slug\\" => _}]."
  def projects(%{base_url: base}, token) do
    "#{base}/api/v1/projects"
    |> Req.get(auth: {:bearer, token}, params: [type: "secret-manager"], retry: false)
    |> case do
      {:ok, %{status: 200, body: %{"projects" => list}}} -> {:ok, list}
      {:ok, %{status: status}} when status in [401, 403] -> {:error, :unauthorized}
      other -> {:error, "project list failed: #{describe(other)}"}
    end
  end

  @doc "Creates a secret manager project with the default environments. Returns {:ok, id}."
  def create_project(%{base_url: base}, token, name) do
    "#{base}/api/v1/projects"
    |> Req.post(auth: {:bearer, token}, json: %{projectName: name}, retry: false)
    |> case do
      {:ok, %{status: 200, body: %{"project" => %{"id" => id}}}} -> {:ok, id}
      other -> {:error, "project create failed: #{describe(other)}"}
    end
  end

  @doc "Adds a shared secret to the project environment root."
  def create_secret(settings, token, name, value),
    do: write_secret(:post, settings, token, name, value)

  @doc "Replaces the value of an existing shared secret."
  def update_secret(settings, token, name, value),
    do: write_secret(:patch, settings, token, name, value)

  defp write_secret(
         method,
         %{base_url: base, project_id: project, environment: env},
         token,
         name,
         value
       ) do
    "#{base}/api/v3/secrets/raw/#{URI.encode(name)}"
    |> then(
      &Req.request(
        method: method,
        url: &1,
        auth: {:bearer, token},
        json: %{
          workspaceId: project,
          environment: env,
          secretPath: "/",
          type: "shared",
          secretValue: value
        },
        retry: false
      )
    )
    |> case do
      {:ok, %{status: 200}} -> :ok
      {:ok, %{status: status}} when status in [401, 403] -> {:error, :unauthorized}
      # Never echo the request: the body holds the secret value
      {:ok, %{status: status}} -> {:error, "#{name}: HTTP #{status}"}
      {:error, error} -> {:error, "#{name}: #{Exception.message(error)}"}
    end
  end

  defp describe({:ok, %{status: status, body: body}}), do: "HTTP #{status} #{inspect(body)}"
  defp describe({:error, error}), do: Exception.message(error)
end
`;

const browserLogin = ({
  AppNameCamel,
  AppNameSnake,
}: Names) => `defmodule ${AppNameCamel}.Infisical.BrowserLogin do
  @moduledoc """
  Dev login without the Infisical CLI: opens <base_url>/login?callback_port=<port> and waits
  for the Infisical web app to POST the session back to a one-shot listener on 127.0.0.1.

  The session token (not any secret) is saved in the user's home dir so later starts reuse it
  until it expires. Delete the file to log out.

  ## Examples

      token = ${AppNameCamel}.Infisical.BrowserLogin.token(settings)
  """
  @timeout :timer.minutes(5)

  @doc "The saved session token, or a fresh browser login when there is none."
  def token(settings) do
    case saved_token() do
      nil -> login(settings)
      token -> {:ok, token}
    end
  end

  @doc """
  Opens the Infisical login page and waits for the session. Returns {:ok, token}.
  Waits 5 minutes, or until the login arrives with \`wait: :forever\`.
  """
  def login(%{base_url: base}, opts \\\\ []) do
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
    |> accept(base, deadline(opts[:wait]))
    |> tap(fn _ -> :gen_tcp.close(socket) end)
    |> case do
      {:ok, token} -> {:ok, save_token(token)}
      error -> error
    end
  end

  defp deadline(:forever), do: :infinity
  defp deadline(_wait), do: System.monotonic_time(:millisecond) + @timeout

  defp time_left(:infinity), do: :infinity
  defp time_left(deadline), do: deadline - System.monotonic_time(:millisecond)

  # One request per connection: answer CORS preflights until the POST with the session arrives
  defp accept(socket, base, deadline) do
    with left when left == :infinity or left > 0 <- time_left(deadline),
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

  # Browsers also open speculative connections that close without a request: skip those
  defp handle(conn, base) do
    case read_request(conn) do
      {:POST, headers} ->
        body = read_body(conn, headers)
        reply(conn, base, 200)
        body |> Jason.decode() |> session_token()

      {_method, _headers} ->
        reply(conn, base, 204)
        :continue

      :closed ->
        :continue
    end
  end

  defp session_token({:ok, %{"JTWToken" => token}}) when is_binary(token), do: {:ok, token}
  defp session_token(_), do: :continue

  defp read_request(conn) do
    case :gen_tcp.recv(conn, 0, 10_000) do
      {:ok, {:http_request, method, _path, _version}} -> {method, read_headers(conn, %{})}
      _ -> :closed
    end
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

    case length > 0 and :gen_tcp.recv(conn, length, 10_000) do
      {:ok, body} -> body
      _ -> ""
    end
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

const project = ({
  AppNameCamel,
  AppNameSnake: _AppNameSnake,
}: Names) => `defmodule ${AppNameCamel}.Infisical.Project do
  @moduledoc """
  Dev only: finds the Infisical project named after the app, or creates it, and writes its id
  into every config/<env>/connections/infisical.exs so other envs use it too.

  ## Examples

      {:ok, project_id} = ${AppNameCamel}.Infisical.Project.ensure(settings, token)
  """
  alias ${AppNameCamel}.Infisical.Api

  @doc "The project id: the configured one, or the app's project found or created. Returns {:ok, id}."
  def ensure(%{project_id: id}, _token) when id not in [nil, ""], do: {:ok, id}

  def ensure(%{app: app} = settings, token) do
    name = to_string(app)

    with {:ok, projects} <- Api.projects(settings, token),
         {:ok, id} <- find_or_create(projects, settings, token, name) do
      save(id)
      IO.puts("[infisical] Using Infisical project \\"#{name}\\" (#{id})")
      {:ok, id}
    end
  end

  defp find_or_create(projects, settings, token, name) do
    case Enum.find(projects, &(&1["name"] == name or &1["slug"] == name)) do
      %{"id" => id} -> {:ok, id}
      nil -> Api.create_project(settings, token, name)
    end
  end

  # Runs under mix from the umbrella root
  defp save(id) do
    "config/*/connections/infisical.exs"
    |> Path.wildcard()
    |> Enum.each(fn file ->
      file
      |> File.read!()
      |> String.replace(
        ~r/project_id: System\\.get_env\\("INFISICAL_PROJECT_ID", "[^"]*"\\)/,
        ~s[project_id: System.get_env("INFISICAL_PROJECT_ID", "#{id}")]
      )
      |> then(&File.write!(file, &1))
    end)
  end
end
`;

const addLocalKeysTask = ({
  AppNameCamel,
  AppNameSnake,
}: Names) => `defmodule Mix.Tasks.Infisical.AddLocalKeys do
  @shortdoc "Adds the keys and connections written in config/<env> to Infisical"
  @moduledoc """
  Copies every non-blank key from config/<env>/external_service_keys/*.exs and every non-blank
  setting from config/<env>/connections/*.exs into the Infisical project, as <GROUP>_<KEY>
  (e.g. email: [api_key: "..."] -> EMAIL_API_KEY, cluster: [hosts: "..."] -> CLUSTER_HOSTS).

      mix infisical.add_local_keys              # dev keys -> the dev environment
      MIX_ENV=prod mix infisical.add_local_keys # prod keys -> the prod environment

  - Not logged in: opens the Infisical login page and waits until the login arrives
  - In Infisical with the same value: left alone
  - Not in Infisical: added
  - In Infisical with a different value: asks y/n, one key at a time
  - Blank or missing locally: never touched in Infisical

  Values are never printed.

  ## Examples

      mix infisical.add_local_keys
  """
  use Mix.Task

  alias ${AppNameCamel}.Infisical.{Api, BrowserLogin, ConfigProvider, Project}

  @app :${AppNameSnake}

  @impl true
  def run(_args) do
    Mix.Task.run("compile")
    {:ok, _} = Application.ensure_all_started(:req)

    settings =
      @app |> Application.get_env(:infisical, []) |> ConfigProvider.settings(@app, Mix.env())

    local = local_keys(for root <- [:keys, :connections], do: Application.get_env(@app, root, []))

    case local do
      [] -> Mix.shell().info("[infisical] No local keys to add.")
      _ -> settings |> session() |> add(local)
    end
  end

  # Non-blank values from the keys and connections files, as [{"GROUP_KEY", value}]
  defp local_keys(trees) do
    for tree <- trees,
        {_category, groups} <- tree,
        {group, values} <- groups,
        {name, value} <- values,
        is_binary(value) and value != "",
        do: {String.upcase("#{group}_#{name}"), value}
  end

  # A saved login, or the browser login (waiting until it arrives); a stale login logs in again
  defp session(settings) do
    {:ok, token} = BrowserLogin.token(settings)

    case remote(settings, token) do
      {:error, :unauthorized} -> settings |> fresh_session() |> ok!()
      result -> ok!(result)
    end
  end

  defp fresh_session(settings) do
    with {:ok, token} <- BrowserLogin.login(settings, wait: :forever),
         do: remote(settings, token)
  end

  defp remote(settings, token) do
    with {:ok, project_id} <- Project.ensure(settings, token),
         settings = %{settings | project_id: project_id},
         {:ok, secrets} <- Api.secrets(settings, token),
         do: {:ok, {settings, token, secrets}}
  end

  defp ok!({:ok, session}), do: session
  defp ok!({:error, reason}), do: Mix.raise("[infisical] #{inspect(reason)}")

  defp add({settings, token, secrets}, local) do
    local
    |> Enum.map(fn {name, value} ->
      apply_key(settings, token, name, value, Map.fetch(secrets, name))
    end)
    |> Enum.frequencies()
    |> report(settings)
  end

  defp apply_key(_settings, _token, _name, value, {:ok, value}), do: :unchanged

  defp apply_key(settings, token, name, value, :error),
    do: settings |> Api.create_secret(token, name, value) |> result(:added)

  defp apply_key(settings, token, name, value, {:ok, _different}) do
    case replace?(name) do
      true -> settings |> Api.update_secret(token, name, value) |> result(:replaced)
      false -> :kept
    end
  end

  # Only y/yes replaces: Enter keeps Infisical's value, since replacing is the destructive answer
  defp replace?(name) do
    "[infisical] #{name} differs in Infisical. Replace it with the local value? [y/N] "
    |> Mix.shell().prompt()
    |> String.trim()
    |> String.downcase()
    |> Kernel.in(["y", "yes"])
  end

  defp result(:ok, outcome), do: outcome
  defp result({:error, reason}, _outcome), do: Mix.raise("[infisical] #{inspect(reason)}")

  defp report(counts, %{environment: env}) do
    [
      added: "added",
      replaced: "replaced",
      unchanged: "already up to date",
      kept: "kept as in Infisical"
    ]
    |> Enum.map(fn {key, label} -> "#{Map.get(counts, key, 0)} #{label}" end)
    |> Enum.join(", ")
    |> then(&Mix.shell().info("[infisical] #{env}: #{&1}"))
  end
end
`;

// [filename, dir under lib/, content]
const FILES = ({ AppNameSnake }: Names): [string, string[], (names: Names) => string][] => [
  ["config_provider.ex", [AppNameSnake, "infisical"], configProvider],
  ["api.ex", [AppNameSnake, "infisical"], api],
  ["browser_login.ex", [AppNameSnake, "infisical"], browserLogin],
  ["project.ex", [AppNameSnake, "infisical"], project],
  ["infisical.add_local_keys.ex", ["mix", "tasks"], addLocalKeysTask],
];

const gen_infisical = (appData: AppData) =>
  Promise.all(
    FILES(appData).map(([filename, dir, content]) =>
      generateFile(
        { dir: join(appData.LibDir, "lib", ...dir), filename, content: content(appData) },
        "gen_infisical",
      ),
    ),
  );

export { gen_infisical };
