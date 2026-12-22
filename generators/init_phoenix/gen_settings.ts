/**
 * Writes <App>.Settings, its local file reader and their test: every setting loaded once at boot, into memory only. APP_ENV=prod uses Infisical alone; any other env layers Infisical, env vars and local files. Names are never listed, so new ones work without a change here.
 *
 * @module generators/init_phoenix/gen_settings
 * @example
 * ```ts
 * import { gen_settings } from "@/generators/init_phoenix/gen_settings";
 * await gen_settings(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const settings = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Settings do
  @moduledoc """
  Every setting and secret, loaded once as the app boots (top of config/runtime.exs) and kept in
  memory only: never compiled in, put in the OS env or written to disk.

  | \`APP_ENV\` | Settings come from | When Infisical can't be read |
  |---|---|---|
  | \`prod\` | Infisical only: env vars and local files are ignored | The app exits with status 1 |
  | anything else (\`local\` when unset) | Infisical, then env vars over it, then local files over both | A warning, then env vars and local files |

  No name is listed anywhere: a new Infisical secret, env var or local file line is there on the
  next boot, under its own name. Local files are \`.env\` in the umbrella root and
  config/<env>/{external_service_keys,connections}/*.exs (see \`${AppNameCamel}.Settings.LocalFiles\`).

  These only choose the rules above and log in to Infisical, so they come from the OS env and are
  not settings themselves: \`APP_ENV\`, \`INFISICAL_PROJECT_ID\`, \`INFISICAL_ENV\` (its environment slug,
  \`APP_ENV\` when unset), \`INFISICAL_SITE_URL\` (self-hosted), and \`INFISICAL_CLIENT_ID\` with
  \`INFISICAL_CLIENT_SECRET\`, or \`INFISICAL_TOKEN\`. Outside prod, local files may hold them too.

  A blank value counts as missing when read, but still covers the one under it: \`NAME=\` in env
  switches off an Infisical value. Blank lines in the config files are placeholders: they cover nothing.

  The boot log names where settings came from, never their values, and inspecting the struct shows
  names only. Before \`load!/1\` runs (while compiling), every setting is missing.

  ## Examples

      ${AppNameCamel}.Settings.get("CLUSTER_HOSTS", "a@localhost,b@localhost")
      ${AppNameCamel}.Settings.fetch!("SECRET_KEY_BASE")
      ${AppNameCamel}.Settings.groups(stripe: [:secret_key])
      #=> [stripe: [secret_key: "..."]]
  """
  alias ${AppNameCamel}.Infisical
  alias ${AppNameCamel}.Settings.LocalFiles
  alias ${AppNameCamel}.Utils.Env

  @bootstrap ~w(APP_ENV INFISICAL_PROJECT_ID INFISICAL_ENV INFISICAL_SITE_URL
                INFISICAL_CLIENT_ID INFISICAL_CLIENT_SECRET INFISICAL_TOKEN)

  @derive {Inspect, only: [:app_env, :sources]}
  defstruct app_env: "local", values: %{}, sources: %{}

  @doc """
  Loads every setting. Called once, by config/runtime.exs.

  Options: \`config_env:\` and \`config_dir:\` find the local files; \`env:\` replaces the OS env, and
  \`stop:\` what a failed prod boot calls (\`System.halt/1\`).
  """
  def load!(opts) do
    env = Keyword.get_lazy(opts, :env, &System.get_env/0)
    app_env = app_env(env)
    local = local_files(app_env, opts)

    app_env
    |> bootstrap(env, local)
    |> Infisical.fetch(browser_session: app_env != "prod" and opts[:config_env] == :dev)
    |> fetched(app_env, opts)
    |> then(&build(app_env, &1, env, local))
    |> tap(&:persistent_term.put(__MODULE__, &1))
    |> tap(&log(&1, opts[:config_env]))
  end

  @doc "The settings for an \`APP_ENV\`, from each source's \`%{name => value}\`."
  def build("prod", infisical, _env, _local), do: merge("prod", infisical: infisical)

  def build(app_env, infisical, env, local),
    do: merge(app_env, infisical: infisical, env: env, local_files: local)

  @doc "A setting, or the default when it is missing or blank."
  def get(name, default \\\\ nil), do: Env.present(all(), name) || default

  @doc "A setting the app can't run without."
  def fetch!(name), do: get(name) || raise("#{name} is not set. #{where(current().app_env)}")

  @doc "Every setting, as \`%{name => value}\`: pass it on, never print it."
  def all, do: current().values

  @doc "Settings named <GROUP>_<KEY>, as \`[group: [key: value]]\` with \\"\\" for missing ones."
  def groups(groups) do
    for {group, keys} <- groups,
        do: {group, for(key <- keys, do: {key, get(LocalFiles.name(group, key), "")})}
  end

  @doc "True when \`APP_ENV\` is prod."
  def prod?, do: current().app_env == "prod"

  defp current, do: :persistent_term.get(__MODULE__, %__MODULE__{})

  defp app_env(env),
    do: (Env.present(env, "APP_ENV") || "local") |> String.trim() |> String.downcase()

  defp local_files("prod", _opts), do: %{}
  defp local_files(_app_env, opts), do: LocalFiles.read(opts[:config_env], opts[:config_dir])

  defp bootstrap(app_env, env, local) do
    local
    |> Map.merge(Map.reject(env, fn {_name, value} -> value == "" end))
    |> Map.take(@bootstrap)
    |> Map.put("APP_ENV", app_env)
  end

  defp fetched({:ok, secrets}, _app_env, _opts), do: secrets

  defp fetched({:error, reason}, "prod", opts) do
    IO.puts(:stderr, "[settings] APP_ENV=prod can't start without Infisical: #{reason}")
    Keyword.get(opts, :stop, &System.halt/1).(1)
    %{}
  end

  defp fetched({:error, reason}, app_env, opts) do
    if opts[:config_env] != :test,
      do: IO.puts(:stderr, "[settings] warning: APP_ENV=#{app_env} without Infisical: #{reason}")

    %{}
  end

  defp merge(app_env, layers) do
    layers = for {source, values} <- layers, do: {source, Map.drop(values, @bootstrap)}

    %__MODULE__{
      app_env: app_env,
      values: Enum.reduce(layers, %{}, fn {_source, values}, acc -> Map.merge(acc, values) end),
      sources: for({source, values} <- layers, {name, _} <- values, into: %{}, do: {name, source})
    }
  end

  defp where("prod"), do: "APP_ENV=prod reads it from Infisical only."
  defp where(app_env), do: "APP_ENV=#{app_env} reads Infisical, env vars and local files."

  defp log(_settings, :test), do: :ok

  defp log(%{app_env: app_env, sources: sources}, _config_env) do
    IO.puts(
      :stderr,
      "[settings] APP_ENV=#{app_env}. From Infisical: #{names(sources, :infisical)}. " <>
        "From local files: #{names(sources, :local_files)}."
    )
  end

  defp names(sources, source) do
    case for {name, ^source} <- sources, do: name do
      [] -> "none"
      names -> names |> Enum.sort() |> Enum.join(" ")
    end
  end
end
`;

const localFiles = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Settings.LocalFiles do
  @moduledoc """
  Reads the local files \`${AppNameCamel}.Settings\` uses outside prod, as \`%{name => value}\`.

  config/<env>/external_service_keys/*.exs and connections/*.exs name each value <GROUP>_<KEY>:
  \`email: [api_key: "..."]\` is \`EMAIL_API_KEY\`, and infisical.exs holds \`INFISICAL_*\`. \`.env\` in the
  umbrella root is plain \`NAME=value\` lines, and wins over them. Both are looked for beside
  config/runtime.exs and under the working directory, so a container can mount them in /app.

  ## Examples

      ${AppNameCamel}.Settings.LocalFiles.read(:dev, "config")
      #=> %{"EMAIL_API_KEY" => "..."}

      ${AppNameCamel}.Settings.LocalFiles.parse_dotenv("A=1\\\\nexport B='two' # why")
      #=> %{"A" => "1", "B" => "two"}
  """

  @app :${AppNameSnake}
  @roots [:keys, :connections]

  @doc "Every value in an env's local files."
  def read(config_env, config_dir) do
    dirs = [config_dir, "config"] |> Enum.map(&Path.expand/1) |> Enum.uniq()

    dirs
    |> Enum.flat_map(&config_files(&1, config_env))
    |> read_config(config_env)
    |> named()
    |> Map.merge(dotenv(dirs))
  end

  @doc "The keys and connections files of an env, sorted."
  def config_files(config_dir, config_env) do
    "#{config_env}/{external_service_keys,connections}/*.exs"
    |> Path.expand(config_dir)
    |> Path.wildcard()
    |> Enum.sort()
  end

  @doc "The app's config held by the given files."
  def read_config(files, config_env) do
    files
    |> Enum.reduce([], &merge_file(&1, &2, config_env))
    |> Keyword.get(@app, [])
  end

  @doc "The non-blank values of that config, by setting name."
  def named(config) do
    groups = for root <- @roots, {_type, groups} <- config[root] || [], group <- groups, do: group

    for {group, values} <- [{:infisical, config[:infisical] || []} | groups],
        {key, value} <- values,
        value not in [nil, ""],
        into: %{},
        do: {name(group, key), to_string(value)}
  end

  @doc "The setting name of a group's key."
  def name(group, key), do: String.upcase("#{group}_#{key}")

  @doc "The values of a dotenv file's text."
  def parse_dotenv(text) do
    line =
      ~r/^\\s*(?:export\\s+)?([A-Za-z_]\\w*)\\s*=\\s*(?:"([^"]*)"|'([^']*)'|(.*?))\\s*(?:(?<=\\s)#.*)?$/

    text
    |> String.split(~r/\\R/)
    |> Enum.map(&Regex.run(line, &1, capture: :all_but_first))
    |> Enum.reject(&is_nil/1)
    |> Map.new(fn [name | values] -> {name, List.last(["" | values])} end)
  end

  defp merge_file(file, config, config_env),
    do: Config.Reader.merge(config, Config.Reader.read!(file, env: config_env, target: :host))

  defp dotenv(dirs) do
    dirs
    |> Enum.map(&Path.expand("../.env", &1))
    |> Enum.filter(&File.regular?/1)
    |> Enum.map(&(&1 |> File.read!() |> parse_dotenv()))
    |> Enum.reduce(%{}, &Map.merge(&2, &1))
  end
end
`;

const settingsTest = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.SettingsTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureIO

  alias ${AppNameCamel}.Settings
  alias ${AppNameCamel}.Settings.LocalFiles

  @infisical %{"NEW_A" => "infisical", "NEW_B" => "infisical", "NEW_C" => "infisical"}
  @env %{"NEW_B" => "env", "NEW_C" => "env", "NEW_D" => "env"}
  @local %{"NEW_C" => "local", "NEW_E" => "local"}

  setup do
    loaded = :persistent_term.get(Settings, %Settings{})
    on_exit(fn -> :persistent_term.put(Settings, loaded) end)
  end

  defp use_settings(settings), do: :persistent_term.put(Settings, settings)

  test "outside prod, env wins over Infisical and local files win over both, for any name" do
    for app_env <- ["local", "dev", "staging", "anything"] do
      assert Settings.build(app_env, @infisical, @env, @local).values == %{
               "NEW_A" => "infisical",
               "NEW_B" => "env",
               "NEW_C" => "local",
               "NEW_D" => "env",
               "NEW_E" => "local"
             }
    end
  end

  test "prod has Infisical's values and nothing else" do
    assert Settings.build("prod", @infisical, @env, @local).values == @infisical
  end

  test "the variables that reach Infisical are not settings" do
    login = %{"INFISICAL_CLIENT_SECRET" => "s", "INFISICAL_TOKEN" => "t", "APP_ENV" => "local"}
    assert Settings.build("local", %{}, login, login).values == %{}
  end

  test "a blank value reads as missing and still covers the one under it" do
    use_settings(Settings.build("local", %{"NEW_A" => "infisical"}, %{"NEW_A" => ""}, %{}))
    assert Settings.get("NEW_A", "default") == "default"
    assert Settings.groups(new: [:a, :b]) == [new: [a: "", b: ""]]
    assert_raise RuntimeError, ~r/NEW_A is not set/, fn -> Settings.fetch!("NEW_A") end
  end

  test "prod stops with status 1 when Infisical can't be read, and ignores env meanwhile" do
    test = self()
    env = %{"APP_ENV" => "prod", "NEW_A" => "env"}

    load = fn ->
      Settings.load!(env: env, config_env: :prod, stop: &send(test, {:stopped, &1}))
    end

    assert capture_io(:stderr, load) =~ "can't start without Infisical"
    assert_received {:stopped, 1}
    assert Settings.get("NEW_A") == nil
  end

  test "outside prod it warns and goes on with env" do
    env = %{"NEW_A" => "env"}
    load = fn -> Settings.load!(env: env, config_env: :docker, config_dir: "none") end

    assert capture_io(:stderr, load) =~ "warning: APP_ENV=local without Infisical"
    assert Settings.get("NEW_A") == "env"
    refute Settings.prod?()
  end

  test "neither the boot log nor inspect shows a value" do
    env = %{"NEW_SECRET" => "hunter2"}
    load = fn -> Settings.load!(env: env, config_env: :docker, config_dir: "none") end

    refute capture_io(:stderr, load) =~ "hunter2"
    settings = Settings.build("local", env, env, env)
    assert inspect(settings) =~ "NEW_SECRET"
    refute inspect(settings) =~ "hunter2"
  end

  test "config files name a value <GROUP>_<KEY> and skip blank ones" do
    config = [
      keys: [anything: [email: [api_key: "k", domain: ""]]],
      connections: [databases: [auth_database: [port: 5433]]],
      infisical: [project_id: "p", env: nil]
    ]

    assert LocalFiles.named(config) ==
             %{
               "EMAIL_API_KEY" => "k",
               "AUTH_DATABASE_PORT" => "5433",
               "INFISICAL_PROJECT_ID" => "p"
             }
  end

  test "dotenv lines may be exported, quoted, commented or blank" do
    text = ~S"""
    # comment
    A=1
    export B="two words" # why
      C = 'x#y'
    D=a#b
    E=c # d
    F=
    not a line
    G=k=v==
    """

    assert LocalFiles.parse_dotenv(text) == %{
             "A" => "1",
             "B" => "two words",
             "C" => "x#y",
             "D" => "a#b",
             "E" => "c",
             "F" => "",
             "G" => "k=v=="
           }
  end
end
`;

const gen_settings = (appData: AppData) => {
  const { LibDir, AppNameSnake } = appData,
    app = join(LibDir, `lib/${AppNameSnake}`);

  return generateFiles(
    [
      [app, "settings.ex", settings(appData)],
      [join(app, "settings"), "local_files.ex", localFiles(appData)],
      [join(LibDir, "test"), "settings_test.exs", settingsTest(appData)],
    ],
    "gen_settings",
  );
};

export { gen_settings };
