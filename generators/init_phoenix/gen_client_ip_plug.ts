/**
 * Writes the ClientIp plug and its test: behind trusted proxies, such as the cluster's load balancer,
 * conn.remote_ip is the client's IP (remote_ip library) instead of the proxy's.
 *
 * @module generators/init_phoenix/gen_client_ip_plug
 * @example
 * ```ts
 * import { gen_client_ip_plug } from "@/generators/init_phoenix/gen_client_ip_plug";
 * await gen_client_ip_plug(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const plug = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Plugs.ClientIp do
  @moduledoc """
  Sets \`conn.remote_ip\` to the client's own IP when the app runs behind proxies: the \`RemoteIp\`
  library reads it from a header, but only for connections that come from a trusted proxy. Every
  other connection keeps its real IP, whatever headers it sends.

  Set in config/<env>/connections/proxies.exs, Infisical or the container's env, as lists separated
  by commas (\`${AppNameCamel}.ClientIpEnv\` combines them for config/runtime.exs):

    * TRUSTED_PROXIES - IPs or CIDR ranges of the proxies. Empty by default: the plug is off, except
      in prod on Cloud Run and Azure Container Apps, whose own proxies are trusted
    * CLIENT_IP_HEADER - the one header to read, \`x-real-ip\` by default (\`x-forwarded-for\` on those)
    * CLIENT_IP_RANGES - private ranges that hold real users (a LAN or VPN). Private IPs are
      otherwise taken for proxies and skipped

  > #### SECURITY WARNING: IP spoofing {: .error}
  >
  > A trusted proxy's header is believed. Get this wrong and anyone can fake their IP: get past the
  > sign-in lockout, rate limiters and IP bans, or lock out someone else's IP.
  >
  >   * List only your own proxies in TRUSTED_PROXIES, never a range that users connect from
  >   * CLIENT_IP_HEADER must be one that your proxy overwrites, or appends to (\`x-forwarded-for\`),
  >     on every request. Never one it passes through as the client sent it
  >   * A CDN's header (\`cf-connecting-ip\`) is safe only when nothing but the CDN can reach your proxy
  >   * With \`x-forwarded-for\`, users on private IPs can fake theirs unless CLIENT_IP_RANGES lists them
  >   * Keep the app's own ports private, so all public traffic is forced through the proxy

  ## Examples

      plug(${AppNameCamel}.Plugs.ClientIp)
  """
  @behaviour Plug

  @everyone ["0.0.0.0/0", "::/0"]

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    config = Application.get_env(:${AppNameSnake}, :client_ip, [])
    proxies = Keyword.get(config, :trusted_proxies, [])

    if trusted?(conn.remote_ip, proxies),
      do: RemoteIp.call(conn, RemoteIp.init(options(config, proxies))),
      else: conn
  end

  defp options(config, proxies),
    do: [
      headers: [Keyword.get(config, :header, "x-real-ip")],
      proxies: proxies,
      clients: Keyword.get(config, :client_ranges, [])
    ]

  # RemoteIp trusts whoever connects, so the connection's own IP is matched first: with everyone else
  # a proxy to skip, it finds the IP only when it is in the list
  defp trusted?(_ip, []), do: false

  defp trusted?(ip, proxies) do
    peer = ip |> ipv4() |> :inet.ntoa() |> to_string()

    nil !=
      RemoteIp.from([{"peer", peer}], headers: ["peer"], proxies: @everyone, clients: proxies)
  end

  # An endpoint that listens on IPv6 sees an IPv4 proxy as ::ffff:a.b.c.d
  defp ipv4({0, 0, 0, 0, 0, 0xFFFF, _, _} = ip), do: :inet.ipv4_mapped_ipv6_address(ip)
  defp ipv4(ip), do: ip
end
`;

const plugTest = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Plugs.ClientIpTest do
  use ExUnit.Case, async: false
  import Plug.Test
  import Plug.Conn

  alias ${AppNameCamel}.Plugs.ClientIp

  @proxy {10, 0, 0, 9}
  @trusted [trusted_proxies: ["10.0.0.9", "203.0.113.0/24"]]

  setup do
    config = Application.get_env(:${AppNameSnake}, :client_ip, [])
    on_exit(fn -> Application.put_env(:${AppNameSnake}, :client_ip, config) end)
  end

  defp remote_ip(config, peer, {name, value}) do
    Application.put_env(:${AppNameSnake}, :client_ip, config)
    conn = :get |> conn("/") |> put_req_header(name, value) |> Map.put(:remote_ip, peer)
    ClientIp.call(conn, []).remote_ip
  end

  test "a trusted proxy's header gives the client's IP" do
    assert remote_ip(@trusted, @proxy, {"x-real-ip", "8.8.8.8"}) == {8, 8, 8, 8}
  end

  test "an IPv4 proxy is trusted on an IPv6 endpoint too" do
    mapped = {0, 0, 0, 0, 0, 0xFFFF, 0x0A00, 0x0009}
    assert remote_ip(@trusted, mapped, {"x-real-ip", "8.8.8.8"}) == {8, 8, 8, 8}
  end

  test "a faked header sent straight to the app is ignored" do
    for peer <- [{10, 0, 0, 8}, {127, 0, 0, 1}, {9, 9, 9, 9}],
        do: assert(remote_ip(@trusted, peer, {"x-real-ip", "8.8.8.8"}) == peer)
  end

  test "no proxy is trusted by default" do
    assert remote_ip([], @proxy, {"x-real-ip", "8.8.8.8"}) == @proxy
  end

  test "only the configured header is read, and a value that is no IP is ignored" do
    assert remote_ip(@trusted, @proxy, {"x-forwarded-for", "8.8.8.8"}) == @proxy
    assert remote_ip(@trusted, @proxy, {"x-real-ip", "nonsense"}) == @proxy
  end

  test "through several proxies, the client is the last IP that is no trusted proxy" do
    config = [header: "x-forwarded-for"] ++ @trusted
    faked_then_client_then_cdn = {"x-forwarded-for", "1.1.1.1, 8.8.8.8, 203.0.113.7"}
    assert remote_ip(config, @proxy, faked_then_client_then_cdn) == {8, 8, 8, 8}
  end

  test "private IPs are users only in the client ranges" do
    header = {"x-real-ip", "192.168.1.5"}
    lan = [client_ranges: ["192.168.0.0/16"]] ++ @trusted

    assert remote_ip(@trusted, @proxy, header) == @proxy
    assert remote_ip(lan, @proxy, header) == {192, 168, 1, 5}
  end
end
`;

const gen_client_ip_plug = (appData: AppData) =>
  generateFiles(
    [
      [join(appData.LibDir, `lib/${appData.AppNameSnake}/plugs`), "client_ip.ex", plug(appData)],
      [join(appData.LibDir, "test/plugs"), "client_ip_test.exs", plugTest(appData)],
    ],
    "gen_client_ip_plug",
  );

export { gen_client_ip_plug };
