/**
 * Writes <App>.ClientIpEnv and its test: the ClientIp plug's settings for runtime.exs, from the running
 * container's env, the compiled connections/proxies.exs or Infisical values, and the cloud platform's own
 * proxies, detected in prod only.
 *
 * @module generators/init_phoenix/gen_client_ip_env
 * @example
 * ```ts
 * import { gen_client_ip_env } from "@/generators/init_phoenix/gen_client_ip_env";
 * await gen_client_ip_env(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const settings = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.ClientIpEnv do
  @moduledoc """
  Builds the \`${AppNameCamel}.Plugs.ClientIp\` settings for config/runtime.exs.

  | Setting | Set on the running container | Otherwise |
  |---|---|---|
  | \`TRUSTED_PROXIES\` | The exact list, even when empty (trust nobody) | connections/proxies.exs or Infisical, plus a detected platform's own proxies |
  | \`CLIENT_IP_HEADER\` | Used unless empty | connections/proxies.exs or Infisical, then \`x-forwarded-for\` on a detected platform, else \`x-real-ip\` |
  | \`CLIENT_IP_RANGES\` | The exact list, even when empty | connections/proxies.exs or Infisical |

  The container's env wins, so a wrong list is fixed by a restart, without a rebuild. An entry that
  is no IP or CIDR range stops the boot, since RemoteIp would otherwise raise on every request.

  > #### SECURITY WARNING: IP spoofing {: .error}
  >
  > Whatever is trusted here can name any client IP. Read the rules in \`${AppNameCamel}.Plugs.ClientIp\`
  > before setting any of these.
  >
  >   * Whoever can change these values, in config/ or in Infisical, decides who can fake an IP. In
  >     Infisical, keep the three in a folder only admins can write to (every folder is read)
  >   * A platform's proxies are trusted only with \`detect_platform: true\` (runtime.exs: prod only)
  >     and when every one of its env vars is set. TRUSTED_PROXIES on the container turns that off
  >   * On a platform the header defaults to \`x-forwarded-for\`, because platforms pass \`x-real-ip\`
  >     on as the client sent it

  In compose.cluster.yaml the nodes trust nginx's fixed address, plus any TRUSTED_PROXIES in
  docker/.env. Behind a CDN or another load balancer, set there \`TRUSTED_PROXIES=<its ranges>\`,
  \`CLIENT_IP_HEADER=x-forwarded-for\` and \`CLIENT_IP_RANGES=\` (empty). The nodes' own ports stay on
  127.0.0.1, so all outside traffic goes through nginx.

  ## Examples

      ${AppNameCamel}.ClientIpEnv.config(System.get_env(), ${AppNameCamel}.Secrets.connection_env(), detect_platform: true)
  """
  alias ${AppNameCamel}.Utils.Env

  @platforms [
    %{
      name: "Cloud Run",
      markers: ~w(K_SERVICE K_REVISION K_CONFIGURATION),
      proxies: ["169.254.0.0/16"]
    },
    %{
      name: "Azure Container Apps",
      markers: ~w(CONTAINER_APP_NAME CONTAINER_APP_REVISION CONTAINER_APP_ENV_DNS_SUFFIX),
      proxies: ["100.100.0.0/17", "100.100.128.0/18", "100.100.192.0/19"]
    }
  ]
  @no_platform %{name: nil, proxies: []}

  @doc "The \`:client_ip\` settings, from the running env and the compiled-in connection settings."
  def config(env, built_in, opts \\\\ []) do
    platform = platform(env, Keyword.get(opts, :detect_platform, false))

    [
      trusted_proxies: proxies(env, built_in, platform),
      header: header(env, built_in, platform),
      client_ranges: Env.list(env["CLIENT_IP_RANGES"] || built_in["CLIENT_IP_RANGES"])
    ]
    |> validate!()
  end

  @doc "What is trusted, as one line for the boot log, or nil when nothing is."
  def notice(settings) do
    case settings[:trusted_proxies] do
      [] -> nil
      proxies -> "[client_ip] Trusting #{settings[:header]} from #{Enum.join(proxies, ", ")}"
    end
  end

  defp platform(_env, false), do: @no_platform

  defp platform(env, true) do
    Enum.find(@platforms, @no_platform, fn %{markers: markers} ->
      Enum.all?(markers, &Env.present(env, &1))
    end)
  end

  defp proxies(%{"TRUSTED_PROXIES" => exact}, _built_in, _platform), do: Env.list(exact)

  defp proxies(_env, built_in, platform),
    do: Enum.uniq(Env.list(built_in["TRUSTED_PROXIES"]) ++ platform.proxies)

  defp header(env, built_in, platform) do
    [env, built_in]
    |> Enum.find_value(default_header(platform), &Env.present(&1, "CLIENT_IP_HEADER"))
    |> String.downcase()
  end

  defp default_header(%{name: nil}), do: "x-real-ip"
  defp default_header(_platform), do: "x-forwarded-for"

  defp validate!(settings) do
    Enum.each(settings[:trusted_proxies] ++ settings[:client_ranges], &RemoteIp.Block.parse!/1)
    settings
  end
end
`;

const settingsTest = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.ClientIpEnvTest do
  use ExUnit.Case, async: true

  alias ${AppNameCamel}.ClientIpEnv

  @cloud_run %{"K_SERVICE" => "web", "K_REVISION" => "web-1", "K_CONFIGURATION" => "web"}
  @container_apps %{
    "CONTAINER_APP_NAME" => "web",
    "CONTAINER_APP_REVISION" => "web--1",
    "CONTAINER_APP_ENV_DNS_SUFFIX" => "x.eastus.azurecontainerapps.io"
  }
  @built_in %{"TRUSTED_PROXIES" => "203.0.113.10", "CLIENT_IP_HEADER" => "X-Client"}
  @detect [detect_platform: true]

  defp proxies(env, built_in, opts), do: ClientIpEnv.config(env, built_in, opts)[:trusted_proxies]

  test "trusts nobody by default" do
    assert ClientIpEnv.config(%{}, %{}, @detect) ==
             [trusted_proxies: [], header: "x-real-ip", client_ranges: []]
  end

  test "a platform adds its proxies to the built-in list" do
    assert proxies(@cloud_run, @built_in, @detect) == ["203.0.113.10", "169.254.0.0/16"]
    assert "100.100.0.0/17" in proxies(@container_apps, %{}, @detect)
    assert ClientIpEnv.config(@cloud_run, %{}, @detect)[:header] == "x-forwarded-for"
  end

  test "a platform is never detected unless asked for" do
    for env <- [@cloud_run, @container_apps],
        opts <- [[], [detect_platform: false]],
        do: assert(proxies(env, %{}, opts) == [])
  end

  test "a platform needs every one of its env vars" do
    for platform <- [@cloud_run, @container_apps], {name, _value} <- platform do
      assert proxies(Map.delete(platform, name), %{}, @detect) == []
      assert proxies(Map.put(platform, name, ""), %{}, @detect) == []
    end
  end

  test "the container's TRUSTED_PROXIES is the exact list: nothing is added" do
    env = Map.put(@cloud_run, "TRUSTED_PROXIES", "10.0.0.9, 10.0.1.0/24")
    assert proxies(env, @built_in, @detect) == ["10.0.0.9", "10.0.1.0/24"]
  end

  test "an empty TRUSTED_PROXIES on the container trusts nobody" do
    assert proxies(Map.put(@cloud_run, "TRUSTED_PROXIES", ""), @built_in, @detect) == []
  end

  test "the container's header wins, an empty one is ignored" do
    header = &ClientIpEnv.config(&1, @built_in)[:header]
    assert header.(%{"CLIENT_IP_HEADER" => "CF-Connecting-IP"}) == "cf-connecting-ip"
    assert header.(%{"CLIENT_IP_HEADER" => ""}) == "x-client"
  end

  test "the container's client ranges win, even when empty" do
    ranges = &ClientIpEnv.config(&1, %{"CLIENT_IP_RANGES" => "10.0.0.0/8"})[:client_ranges]
    assert ranges.(%{}) == ["10.0.0.0/8"]
    assert ranges.(%{"CLIENT_IP_RANGES" => ""}) == []
  end

  test "an entry that is no IP or range stops the boot" do
    assert_raise ArgumentError, fn ->
      ClientIpEnv.config(%{"TRUSTED_PROXIES" => "lb.local"}, %{})
    end
  end

  test "the boot notice says what is trusted" do
    assert ClientIpEnv.notice(trusted_proxies: [], header: "x-real-ip") == nil

    assert ClientIpEnv.notice(trusted_proxies: ["10.0.0.9"], header: "x-real-ip") =~
             "x-real-ip from 10.0.0.9"
  end
end
`;

const gen_client_ip_env = (appData: AppData) =>
  generateFiles(
    [
      [join(appData.LibDir, `lib/${appData.AppNameSnake}`), "client_ip_env.ex", settings(appData)],
      [join(appData.LibDir, "test"), "client_ip_env_test.exs", settingsTest(appData)],
    ],
    "gen_client_ip_env",
  );

export { gen_client_ip_env };
