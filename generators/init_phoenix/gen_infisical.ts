/**
 * Writes the Infisical client <App>.Settings loads secrets with at boot (REST API, no CLI): login by token, machine identity or a saved dev session. Also mix infisical.login (dev browser login, finds or creates the project) and mix infisical.add_local_keys (push local values up).
 *
 * @module generators/init_phoenix/gen_infisical
 * @example
 * ```ts
 * import { gen_infisical } from "@/generators/init_phoenix/gen_infisical";
 * await gen_infisical(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const client = ({ AppNameCamel, AppNameSnake }: AppData) => `defmodule ${AppNameCamel}.Infisical do
  @moduledoc """
  Reads the project's secrets for \`${AppNameCamel}.Settings\`, through Infisical's API (no CLI, nothing saved).

  It logs in with \`INFISICAL_TOKEN\`, else with the machine identity in \`INFISICAL_CLIENT_ID\` and
  \`INFISICAL_CLIENT_SECRET\`, else, in dev, with the session \`mix infisical.login\` saved.

  ## Examples

      ${AppNameCamel}.Infisical.fetch(%{"APP_ENV" => "prod", "INFISICAL_TOKEN" => token, "INFISICAL_PROJECT_ID" => id})
      #=> {:ok, %{"SECRET_KEY_BASE" => "..."}}
  """
  alias ${AppNameCamel}.Infisical.{Api, BrowserLogin}
  alias ${AppNameCamel}.Settings.LocalFiles
  alias ${AppNameCamel}.Utils.Env

  @app :${AppNameSnake}

  @doc "Every secret of the project environment. An error says why, never with a value."
  def fetch(bootstrap, opts \\\\ []) do
    connection = connection(bootstrap)

    with {:ok, login} <- login(connection, Keyword.get(opts, :browser_session, false)),
         :ok <- project(connection),
         {:ok, _} <- Application.ensure_all_started(:req),
         {:ok, token} <- token(connection, login) do
      connection |> Api.secrets(token) |> explain(login)
    end
  rescue
    error -> {:error, Exception.message(error)}
  end

  @doc "How to reach Infisical, from the bootstrap variables (see \`${AppNameCamel}.Settings\`)."
  def connection(bootstrap) do
    %{
      app: @app,
      base_url: Env.present(bootstrap, "INFISICAL_SITE_URL") || "https://app.infisical.com",
      project_id: Env.present(bootstrap, "INFISICAL_PROJECT_ID"),
      environment:
        Env.present(bootstrap, "INFISICAL_ENV") || Env.present(bootstrap, "APP_ENV") || "dev",
      client_id: Env.present(bootstrap, "INFISICAL_CLIENT_ID"),
      client_secret: Env.present(bootstrap, "INFISICAL_CLIENT_SECRET"),
      token: Env.present(bootstrap, "INFISICAL_TOKEN")
    }
  end

  @doc "The same for a mix task: the OS env over the env's connections/infisical.exs."
  def local_connection(config_env, config_dir \\\\ "config") do
    config_dir
    |> LocalFiles.config_files(config_env)
    |> LocalFiles.read_config(config_env)
    |> Keyword.take([:infisical])
    |> LocalFiles.named()
    |> Map.merge(Map.reject(System.get_env(), fn {_name, value} -> value == "" end))
    |> connection()
  end

  defp login(%{token: token}, _session?) when token != nil, do: {:ok, :token}

  defp login(%{client_id: id, client_secret: secret}, _session?) when id != nil and secret != nil,
    do: {:ok, :machine_identity}

  defp login(_connection, true) do
    if BrowserLogin.saved?(), do: {:ok, :session}, else: {:error, "run mix infisical.login"}
  end

  defp login(_connection, false),
    do: {:error, "set INFISICAL_CLIENT_ID and INFISICAL_CLIENT_SECRET, or INFISICAL_TOKEN"}

  defp project(%{project_id: nil}), do: {:error, "INFISICAL_PROJECT_ID is not set"}
  defp project(_connection), do: :ok

  defp token(%{token: token}, :token), do: {:ok, token}
  defp token(connection, :machine_identity), do: Api.universal_auth(connection)
  defp token(connection, :session), do: BrowserLogin.token(connection)

  defp explain({:error, :unauthorized}, :session),
    do: {:error, "the saved login has expired, run mix infisical.login"}

  defp explain({:error, :unauthorized}, _login),
    do: {:error, "this login can't read the project's environment"}

  defp explain(result, _login), do: result
end
`;

const api = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Infisical.Api do
  @moduledoc """
  Infisical REST calls: universal auth login and raw secrets.

  ## Examples

      {:ok, token} = ${AppNameCamel}.Infisical.Api.universal_auth(%{base_url: url, client_id: id, client_secret: secret})

  Errors never echo the request: the body holds the secret value.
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

  @doc """
  All secrets of the project environment, every folder included, as %{name => value}. The one
  nearest the root wins when two folders hold a name, so a hand-set root secret overrides the
  values a release's Terraform writes in its own folder.
  """
  def secrets(%{base_url: base, project_id: project, environment: env}, token) do
    "#{base}/api/v3/secrets/raw"
    |> Req.get(
      auth: {:bearer, token},
      params: [workspaceId: project, environment: env, secretPath: "/", recursive: true],
      retry: false
    )
    |> case do
      {:ok, %{status: 200, body: %{"secrets" => list}}} ->
        {:ok,
         list |> Enum.sort_by(&depth/1, :desc) |> Map.new(&{&1["secretKey"], &1["secretValue"]})}

      {:ok, %{status: status}} when status in [401, 403] ->
        {:error, :unauthorized}

      other ->
        {:error, "secrets fetch failed: #{describe(other)}"}
    end
  end

  @doc ~s(Projects the user can see, as [%{"id" => _, "name" => _, "slug" => _}].)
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
      {:ok, %{status: status}} -> {:error, "#{name}: HTTP #{status}"}
      {:error, error} -> {:error, "#{name}: #{Exception.message(error)}"}
    end
  end

  defp depth(secret),
    do: (secret["secretPath"] || "/") |> String.split("/", trim: true) |> length()

  defp describe({:ok, %{status: status, body: %{"message" => message}}}) when is_binary(message),
    do: "HTTP #{status} #{message}"

  defp describe({:ok, %{status: status}}), do: "HTTP #{status}"
  defp describe({:error, error}), do: Exception.message(error)
end
`;

const browserLogin = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Infisical.BrowserLogin do
  @moduledoc """
  Dev login without the Infisical CLI: opens <base_url>/login?callback_port=<port> and waits
  for the Infisical web app to POST the session back to a one-shot listener on 127.0.0.1.

  The session token (not any secret) is saved in the user's home dir so later starts reuse it
  until it expires. Delete the file to log out.

  ## Examples

      token = ${AppNameCamel}.Infisical.BrowserLogin.token(settings)

  The login listener takes one request per connection, answering CORS preflights until the POST
  with the session arrives; speculative browser connections that close without a request are skipped.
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

  @doc "Whether a login session is saved."
  def saved?, do: saved_token() != nil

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

const project = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Infisical.Project do
  @moduledoc """
  Dev only: finds the Infisical project named after the app, or creates it, and writes its id
  into every config/<env>/connections/infisical.exs so other envs use it too.

  ## Examples

      {:ok, project_id} = ${AppNameCamel}.Infisical.Project.ensure(settings, token)

  Saving runs under mix from the umbrella root.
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

  defp save(id) do
    "config/*/connections/infisical.exs"
    |> Path.wildcard()
    |> Enum.each(fn file ->
      file
      |> File.read!()
      |> String.replace(
        ~r/project_id: "[^"]*"/,
        ~s(project_id: "#{id}")
      )
      |> then(&File.write!(file, &1))
    end)
  end
end
`;

const addLocalKeysTask = ({
  AppNameCamel,
}: AppData) => `defmodule Mix.Tasks.Infisical.AddLocalKeys do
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

  Local keys are the non-blank values of the keys and connections files, not \`.env\`. It uses a
  saved login, or the browser login (waiting until it arrives); a stale login logs in again. Only
  y/yes replaces a value: Enter keeps Infisical's, since replacing is the destructive answer.
  """
  use Mix.Task

  alias ${AppNameCamel}.Infisical
  alias ${AppNameCamel}.Infisical.{Api, BrowserLogin, Project}
  alias ${AppNameCamel}.Settings.LocalFiles

  @impl true
  def run(_args) do
    Mix.Task.run("compile")
    {:ok, _} = Application.ensure_all_started(:req)

    case local_keys(Mix.env()) do
      [] -> Mix.shell().info("[infisical] No local keys to add.")
      local -> Mix.env() |> Infisical.local_connection() |> session() |> add(local)
    end
  end

  defp local_keys(config_env) do
    "config"
    |> LocalFiles.config_files(config_env)
    |> LocalFiles.read_config(config_env)
    |> Keyword.take([:keys, :connections])
    |> LocalFiles.named()
    |> Enum.sort()
  end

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
    |> Enum.map_join(", ", fn {key, label} -> "#{Map.get(counts, key, 0)} #{label}" end)
    |> then(&Mix.shell().info("[infisical] #{env}: #{&1}"))
  end
end
`;

const loginTask = ({ AppNameCamel }: AppData) => `defmodule Mix.Tasks.Infisical.Login do
  @shortdoc "Logs in to Infisical in the browser, so dev loads its settings from there"
  @moduledoc """
  Saves an Infisical login for dev and finds, or creates, the Infisical project named after this
  app. Settings load from it on every later start: a changed secret needs a restart, not a rebuild.

  Prod and other servers never use this login, only a machine identity (\`INFISICAL_CLIENT_ID\`,
  \`INFISICAL_CLIENT_SECRET\`) or \`INFISICAL_TOKEN\`.

  ## Examples

      mix infisical.login
  """
  use Mix.Task

  alias ${AppNameCamel}.Infisical
  alias ${AppNameCamel}.Infisical.{BrowserLogin, Project}

  @impl true
  def run(_args) do
    Mix.Task.run("compile")
    {:ok, _} = Application.ensure_all_started(:req)
    connection = Infisical.local_connection(Mix.env())

    with {:ok, token} <- BrowserLogin.login(connection),
         {:ok, _project_id} <- Project.ensure(connection, token) do
      Mix.shell().info("[infisical] Logged in. Settings load from Infisical on the next start.")
    else
      {:error, reason} -> Mix.raise("[infisical] #{inspect(reason)}")
    end
  end
end
`;

const gen_infisical = (appData: AppData) => {
  const app = join(appData.LibDir, `lib/${appData.AppNameSnake}`),
    tasks = join(appData.LibDir, "lib/mix/tasks");

  return generateFiles(
    [
      [app, "infisical.ex", client(appData)],
      [join(app, "infisical"), "api.ex", api(appData)],
      [join(app, "infisical"), "browser_login.ex", browserLogin(appData)],
      [join(app, "infisical"), "project.ex", project(appData)],
      [tasks, "infisical.add_local_keys.ex", addLocalKeysTask(appData)],
      [tasks, "infisical.login.ex", loginTask(appData)],
    ],
    "gen_infisical",
  );
};

export { gen_infisical };
