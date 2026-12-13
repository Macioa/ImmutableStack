/**
 * Writes the shared utils auth uses: env parsing, the client's remote IP and expiry checks.
 *
 * @module generators/add_auth/add_auth_utils
 * @example
 * ```ts
 * import { add_auth_utils } from "@/generators/add_auth/add_auth_utils";
 * await add_auth_utils(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_env = async ({ LibDir, AppNameCamel }: ApiAppData) => {
  const dir = join(LibDir, "lib/utils"),
    content = `defmodule ${AppNameCamel}.Utils.Env do
  @moduledoc """
  Reads typed values from an env map (System.get_env/0 or a test map), falling back to a
  default when the name is unset or blank.

  ## Examples

      ${AppNameCamel}.Utils.Env.int(%{"SIGN_IN_LOCKOUT_ATTEMPTS" => "5"}, "SIGN_IN_LOCKOUT_ATTEMPTS", 10)
      #=> 5

      ${AppNameCamel}.Utils.Env.bool(%{}, "ALLOW_EMAIL_CODES", true)
      #=> true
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
end
`;

  return generateFile({ dir, filename: "env.ex", content }, "add_auth_env");
};

const add_auth_remote_ip = async ({ LibDir, AppNameCamel }: ApiAppData) => {
  const dir = join(LibDir, "lib/utils"),
    content = `defmodule ${AppNameCamel}.Utils.RemoteIp do
  @moduledoc """
  Turns a connection's remote IP (an \`:inet\` tuple, a string or nil) into a plain string.

  ## Examples

      ${AppNameCamel}.Utils.RemoteIp.to_string({127, 0, 0, 1})
      #=> "127.0.0.1"

      ${AppNameCamel}.Utils.RemoteIp.to_string(nil)
      #=> ""
  """

  @doc "The IP as a string; empty when there is none."
  def to_string(nil), do: ""
  def to_string(ip) when is_tuple(ip), do: ip |> :inet.ntoa() |> Kernel.to_string()
  def to_string(ip), do: Kernel.to_string(ip)
end
`;

  return generateFile({ dir, filename: "remote_ip.ex", content }, "add_auth_remote_ip");
};

const add_auth_expiry = async ({ LibDir, AppNameCamel }: ApiAppData) => {
  const dir = join(LibDir, "lib/utils"),
    content = `defmodule ${AppNameCamel}.Utils.Expiry do
  @moduledoc """
  Limits a query to rows whose optional expires_at has not passed. A row without one never expires.

  ## Examples

      UserAccess |> ${AppNameCamel}.Utils.Expiry.unexpired() |> Repo.all()
  """
  import Ecto.Query

  @doc "Keeps the rows of the query's main table that have not expired."
  def unexpired(query) do
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    where(query, [row], is_nil(row.expires_at) or row.expires_at > ^now)
  end
end
`;

  return generateFile({ dir, filename: "expiry.ex", content }, "add_auth_expiry");
};

/** Writes every file of this part of auth */
const add_auth_utils = (appData: ApiAppData) =>
  Promise.all([add_auth_env(appData), add_auth_remote_ip(appData), add_auth_expiry(appData)]);

export { add_auth_utils, add_auth_env, add_auth_remote_ip, add_auth_expiry };
