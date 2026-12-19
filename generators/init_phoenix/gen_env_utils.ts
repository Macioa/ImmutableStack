/**
 * Writes the utils every app starts with: <App>.Utils.Env (typed, blank-safe env values and lists) and
 * <App>.Utils.RemoteIp (a connection's IP as IPv4 and as text), and their test. add_auth writes them too,
 * for projects initialized before they were part of init.
 *
 * @module generators/init_phoenix/gen_env_utils
 * @example
 * ```ts
 * import { gen_env_utils } from "@/generators/init_phoenix/gen_env_utils";
 * await gen_env_utils(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const env = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Utils.Env do
  @moduledoc """
  Reads typed values from an env map (System.get_env/0 or a test map), falling back to a
  default when the name is unset or blank, and splits values that hold a list.

  ## Examples

      ${AppNameCamel}.Utils.Env.int(%{"SIGN_IN_LOCKOUT_ATTEMPTS" => "5"}, "SIGN_IN_LOCKOUT_ATTEMPTS", 10)
      #=> 5

      ${AppNameCamel}.Utils.Env.bool(%{}, "ALLOW_EMAIL_CODES", true)
      #=> true

      ${AppNameCamel}.Utils.Env.list("10.0.0.9, 10.0.1.0/24")
      #=> ["10.0.0.9", "10.0.1.0/24"]
  """

  @doc "A whole number, or the default."
  def int(env, name, default) do
    case present(env, name) do
      nil -> default
      value -> String.to_integer(value)
    end
  end

  @doc "true for \\"true\\", false for \\"false\\", otherwise the default."
  def bool(env, name, default) do
    case present(env, name) do
      "true" -> true
      "false" -> false
      _ -> default
    end
  end

  @doc "The value when set and not blank, otherwise nil."
  def present(env, name) do
    case Map.get(env, name) do
      value when value in [nil, ""] -> nil
      value -> value
    end
  end

  @doc "The entries of a value separated by commas or spaces; none when it is nil or blank."
  def list(nil), do: []
  def list(value), do: String.split(value, [",", " "], trim: true)
end
`;

const remote_ip = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Utils.RemoteIp do
  @moduledoc """
  Turns a connection's remote IP (an \`:inet\` tuple, a string or nil) into a plain string, and an
  IPv4 address seen by an IPv6 endpoint (::ffff:a.b.c.d) back into IPv4.

  ## Examples

      ${AppNameCamel}.Utils.RemoteIp.to_string({127, 0, 0, 1})
      #=> "127.0.0.1"

      ${AppNameCamel}.Utils.RemoteIp.to_string(nil)
      #=> ""

      ${AppNameCamel}.Utils.RemoteIp.ipv4({0, 0, 0, 0, 0, 0xFFFF, 0x7F00, 0x0001})
      #=> {127, 0, 0, 1}
  """

  @doc "The IP as a string; empty when there is none."
  def to_string(nil), do: ""
  def to_string(ip) when is_tuple(ip), do: ip |> :inet.ntoa() |> Kernel.to_string()
  def to_string(ip), do: Kernel.to_string(ip)

  @doc "The IPv4 address inside an IPv4-mapped IPv6 one; any other IP as it is."
  def ipv4({0, 0, 0, 0, 0, 0xFFFF, _, _} = ip), do: :inet.ipv4_mapped_ipv6_address(ip)
  def ipv4(ip), do: ip
end
`;

const utilsTest = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Utils.EnvTest do
  use ExUnit.Case, async: true

  alias ${AppNameCamel}.Utils.{Env, RemoteIp}

  test "a list takes commas, spaces or both, and nothing from a blank value" do
    assert Env.list("a,b, c d") == ["a", "b", "c", "d"]
    for blank <- [nil, "", " , "], do: assert(Env.list(blank) == [])
  end

  test "a blank value is not present" do
    assert Env.present(%{"A" => "x"}, "A") == "x"
    for env <- [%{}, %{"A" => ""}], do: assert(Env.present(env, "A") == nil)
  end

  test "an IPv4-mapped IPv6 address becomes IPv4, any other IP stays" do
    assert RemoteIp.ipv4({0, 0, 0, 0, 0, 0xFFFF, 0x0A00, 0x0009}) == {10, 0, 0, 9}
    for ip <- [{10, 0, 0, 9}, {0, 0, 0, 0, 0, 0, 0, 1}], do: assert(RemoteIp.ipv4(ip) == ip)
  end
end
`;

const gen_env_utils = (appData: AppData) =>
  generateFiles(
    [
      [join(appData.LibDir, "lib/utils"), "env.ex", env(appData)],
      [join(appData.LibDir, "lib/utils"), "remote_ip.ex", remote_ip(appData)],
      [join(appData.LibDir, "test/utils"), "env_test.exs", utilsTest(appData)],
    ],
    "gen_env_utils",
  );

export { gen_env_utils };
