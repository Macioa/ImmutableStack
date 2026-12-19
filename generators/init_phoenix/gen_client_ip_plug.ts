/**
 * Writes the ClientIp plug and its test: behind the cluster's load balancer, conn.remote_ip is the client's IP
 * instead of the load balancer's.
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
  Sets \`conn.remote_ip\` to the client's own IP when the app runs behind its load balancer, from the
  \`x-real-ip\` header nginx writes over whatever the client sent.

  Off unless \`config :${AppNameSnake}, :trust_proxy\` is true (TRUST_PROXY=true, set by
  compose.cluster.yaml).

  > #### SECURITY WARNING: IP spoofing {: .error}
  >
  > With TRUST_PROXY=true, the app believes any \`x-real-ip\` header it receives. Turn it on only when
  > BOTH are true:
  >
  >   * the app can NOT be reached directly from the public internet: all traffic is forced through
  >     the proxy, and the app's own ports are private
  >   * the proxy overwrites \`x-real-ip\` on every request, as docker/nginx/cluster.conf does
  >
  > Otherwise anyone can send a fake \`x-real-ip\` and get past the sign-in lockout, rate limiters and
  > IP bans, or lock out someone else's IP.

  ## Examples

      plug(${AppNameCamel}.Plugs.ClientIp)
  """
  @behaviour Plug
  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    with true <- Application.get_env(:${AppNameSnake}, :trust_proxy, false),
         [header] <- get_req_header(conn, "x-real-ip"),
         {:ok, ip} <- header |> String.to_charlist() |> :inet.parse_strict_address() do
      %{conn | remote_ip: ip}
    else
      _ -> conn
    end
  end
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

  setup do
    trust = Application.get_env(:${AppNameSnake}, :trust_proxy, false)
    on_exit(fn -> Application.put_env(:${AppNameSnake}, :trust_proxy, trust) end)
  end

  defp remote_ip(trust, header) do
    Application.put_env(:${AppNameSnake}, :trust_proxy, trust)
    (conn(:get, "/") |> put_req_header("x-real-ip", header) |> ClientIp.call([])).remote_ip
  end

  test "behind the load balancer, the client's IP is the one nginx sent" do
    assert remote_ip(true, "10.1.2.3") == {10, 1, 2, 3}
    assert remote_ip(true, "::1") == {0, 0, 0, 0, 0, 0, 0, 1}
  end

  test "without a load balancer the header is ignored, so a client can't fake its IP" do
    assert remote_ip(false, "10.1.2.3") == {127, 0, 0, 1}
  end

  test "a header that is no IP leaves the connection's own" do
    assert remote_ip(true, "nonsense") == {127, 0, 0, 1}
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
