/**
 * Writes the SecurityHeaders plug, which puts the security headers from config (:security_headers) on every
 * response of the endpoint it is plugged into, with the UI's API origins in the CSP's connect-src.
 *
 * @module generators/init_phoenix/gen_security_headers_plug
 * @example
 * ```ts
 * import { gen_security_headers_plug } from "@/generators/init_phoenix/gen_security_headers_plug";
 * await gen_security_headers_plug(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const gen_security_headers_plug = async ({ AppNameCamel, AppNameSnake, LibDir }: AppData) => {
  const dir = join(LibDir, `/lib/${AppNameSnake}/plugs/`),
    content = `defmodule ${AppNameCamel}.Plugs.SecurityHeaders do
  @moduledoc """
  Puts the security headers on every response of the endpoint it is plugged into, static files
  and third-party mounts (Swagger UI, LiveDashboard) included.

  Reads \`config :${AppNameSnake}, :security_headers\` on each request, so every env's config file and
  config/runtime.exs apply. Env files override single entries, since config deep-merges keyword
  lists, and a \`nil\` value drops a header or a CSP directive.

    * \`headers\` - sent as they are, e.g. \`"x-frame-options": "DENY"\`
    * \`csp\` - directives joined into content-security-policy, e.g. \`script_src: "'self'"\`
    * \`extra_connect_src\` - more origins for connect-src (CSP_CONNECT_SRC in runtime.exs)

  connect-src also gets the origin of every \`*_URL\` in \`config :${AppNameSnake}, :ui\`, so the UI can
  call each API and socket, and an API added later, without another setting.

  ## Examples

      plug(${AppNameCamel}.Plugs.SecurityHeaders)
  """
  @behaviour Plug
  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts),
    do: merge_resp_headers(conn, headers(Application.get_env(:${AppNameSnake}, :security_headers, [])))

  @doc "The headers to send for a :security_headers config, CSP included."
  def headers(config) do
    named = present(Keyword.get(config, :headers, []))
    csp = csp(config)

    Enum.map(named, fn {name, value} -> {Atom.to_string(name), value} end) ++
      if csp == "", do: [], else: [{"content-security-policy", csp}]
  end

  defp csp(config) do
    config
    |> Keyword.get(:csp, [])
    |> present()
    |> Enum.map(&directive(&1, config))
    |> Enum.join("; ")
  end

  defp directive({:connect_src, value}, config) do
    sources = [value | ui_origins()] ++ Keyword.get(config, :extra_connect_src, [])
    "connect-src " <> (sources |> Enum.uniq() |> Enum.join(" "))
  end

  defp directive({name, value}, _config),
    do: String.replace(Atom.to_string(name), "_", "-") <> " " <> value

  defp ui_origins do
    :${AppNameSnake}
    |> Application.get_env(:ui, [])
    |> Enum.filter(fn {key, value} ->
      String.ends_with?(to_string(key), "_URL") and is_binary(value)
    end)
    |> Enum.map(fn {_key, url} -> origin(URI.parse(url)) end)
    |> Enum.reject(&is_nil/1)
  end

  defp origin(%URI{scheme: scheme, host: host, port: port})
       when is_binary(scheme) and is_binary(host),
       do: "#{scheme}://#{host}:#{port}"

  defp origin(_uri), do: nil

  defp present(entries), do: Enum.reject(entries, fn {_key, value} -> is_nil(value) end)
end
`;

  return generateFile(
    { filename: "security_headers.ex", dir, content },
    "gen_security_headers_plug",
  );
};

export { gen_security_headers_plug };
