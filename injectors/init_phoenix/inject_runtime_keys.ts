/**
 * Adds the external service key resolver to the top of config/runtime.exs: values from the keys files win, and blank ones fall back to env vars while allow_env_keys is on.
 *
 * @module injectors/init_phoenix/inject_runtime_keys
 * @example
 * ```ts
 * import { inject_runtime_keys } from "@/injectors/init_phoenix/inject_runtime_keys";
 * await inject_runtime_keys(appData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";

const MARKER = "# External service keys";

const resolver = (app: string, camel: string) => `
${MARKER} (config/<env>/external_service_keys/*.exs). A value written in a keys file
# always wins. A blank one falls back to its environment variable, <GROUP>_<KEY>
# (e.g. EMAIL_API_KEY), only while :allow_env_keys is on (default: on outside prod).
# key.(category, group, name) returns the value, or nil when there is none.
allow_env_keys = Application.get_env(:${app}, :allow_env_keys, false)
# Blank keys and connection settings are filled from Infisical first, in one pull
# (see config/<env>/connections/infisical.exs)
pulled = ${camel}.Infisical.ConfigProvider.pull(:${app}, config_env())
file_keys = Keyword.get(pulled, :keys, [])
file_connections = Keyword.get(pulled, :connections, [])
config :${app}, :keys, file_keys
config :${app}, :connections, file_connections

# Connection settings written in config/<env>/connections/*.exs or pulled from Infisical, by env
# var name (e.g. CLUSTER_HOSTS, AUTH_DATABASE_HOST): they win over the env var of the same name
connection_env =
  for {_type, groups} <- file_connections,
      {group, values} <- groups,
      {name, value} <- values,
      value not in ["", nil],
      into: %{},
      do: {String.upcase("#{group}_#{name}"), to_string(value)}

key = fn category, group, name ->
  value = file_keys |> Keyword.get(category, []) |> Keyword.get(group, []) |> Keyword.get(name, "")
  value = if value in ["", nil] and allow_env_keys, do: System.get_env(String.upcase("#{group}_#{name}"), ""), else: value
  if value in ["", nil], do: nil, else: value
end

# Every key of a category, resolved, with "" for missing values
keys = fn category ->
  for {group, values} <- Keyword.get(file_keys, category, []),
      do: {group, for({name, _value} <- values, do: {name, key.(category, group, name) || ""})}
end

# Features (add_auth: oauth, email) read their keys below this line, databases their connections
_ = {key, keys, connection_env}
`;

const keysFirst = (app: string, camel: string) => (content: string) =>
  content.includes(MARKER)
    ? content
    : content.replace(/import Config\n/, `import Config\n${resolver(app, camel)}`);

const inject_runtime_keys = ({ UmbrellaDir, AppNameSnake, AppNameCamel }: AppData) => {
  const injections: Injection[] = [
    [
      InjectType.REPLACE,
      /[\s\S]*/,
      (content: string) => keysFirst(AppNameSnake, AppNameCamel)(content),
    ],
  ];
  return inject_file(
    { file: join(UmbrellaDir, "config", "runtime.exs"), injections },
    "inject_runtime_keys",
  );
};

export { inject_runtime_keys };
