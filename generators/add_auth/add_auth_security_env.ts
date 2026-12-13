/**
 * Writes SecurityEnv: every security setting built from env in one documented module, applied by runtime.exs.
 *
 * @module generators/add_auth/add_auth_security_env
 * @example
 * ```ts
 * import { add_auth_security_env } from "@/generators/add_auth/add_auth_security_env";
 * await add_auth_security_env(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_security_env_module = async ({
  LibDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  ApiNameSnake,
}: ApiAppData) => {
  const dir = join(LibDir, `lib/${AppNameSnake}`),
    content = `defmodule ${AppNameCamel}.SecurityEnv do
  @moduledoc """
  Builds the security settings from env, for config/runtime.exs, as \`{app, settings}\` pairs.

  | Env | Default | What it does |
  |---|---|---|
  | \`SIGN_IN_LOCKOUT_ATTEMPTS\` | 10 | Failed sign-ins (password or second factor), per email and per IP, before a lock. 0 turns lockout off |
  | \`SIGN_IN_LOCKOUT_WINDOW_MINUTES\` | 15 | Minutes the failures are counted in |
  | \`SIGN_IN_LOCKOUT_MINUTES\` | 15 | Minutes a lock lasts |
  | \`SESSION_IDLE_MINUTES\` | 30 | Minutes without a request before a session ends (each refresh starts a new session token) |
  | \`SESSION_MAX_HOURS\` | 12 | Hours after sign-in a session ends, however active |
  | \`REQUIRE_2FA\` | config file (false) | \`true\` requires two-factor for everyone, over every account's setting |
  | \`ALLOW_EMAIL_CODES\` | true | \`false\` stops emailed codes counting as a second factor, over every account's setting |
  | \`OAUTH_TOKEN_KEY\` | local key outside prod | Base64 of 32 random bytes (\`openssl rand -base64 32\`) that encrypts stored OAuth tokens |

  The session defaults follow NIST 800-63B AAL2 (12 hours, 30 minutes idle) and the CJIS
  30 minute idle lock. Accounts can still require two-factor, or turn emailed codes off, for
  themselves and their sub-accounts.

  ## Examples

      System.get_env()
      |> ${AppNameCamel}.SecurityEnv.config(key_required: config_env() == :prod)
      |> Enum.each(fn {app, settings} -> config(app, settings) end)
  """
  alias ${AppNameCamel}.Utils.Env

  @doc """
  The settings to apply. Raises when \`key_required\` is set and OAUTH_TOKEN_KEY is missing.
  """
  def config(env, opts \\\\ []) do
    [
      {:${AppNameSnake}_${ApiNameSnake}, sign_in_lockout: lockout(env)},
      {:ithibati, session_validity: {Env.int(env, "SESSION_IDLE_MINUTES", 30), :minute}},
      {:${AppNameSnake},
       [
         {${ApiNameCamel}.Accounts.SessionRotation, max_hours: Env.int(env, "SESSION_MAX_HOURS", 12)},
         allow_email_codes: Env.bool(env, "ALLOW_EMAIL_CODES", true)
       ] ++ require_2fa(env)}
    ] ++ oauth_token_key(env, Keyword.get(opts, :key_required, false))
  end

  defp lockout(env),
    do: [
      attempts: Env.int(env, "SIGN_IN_LOCKOUT_ATTEMPTS", 10),
      window_minutes: Env.int(env, "SIGN_IN_LOCKOUT_WINDOW_MINUTES", 15),
      minutes: Env.int(env, "SIGN_IN_LOCKOUT_MINUTES", 15)
    ]

  defp require_2fa(env) do
    case Env.present(env, "REQUIRE_2FA") do
      nil -> []
      value -> [require_2fa: value == "true"]
    end
  end

  defp oauth_token_key(env, key_required) do
    case {Env.present(env, "OAUTH_TOKEN_KEY"), key_required} do
      {nil, true} -> raise "OAUTH_TOKEN_KEY is not set"
      {nil, false} -> []
      {key, _} -> [{:${AppNameSnake}_${ApiNameSnake}_db, oauth_token_key: key}]
    end
  end
end
`;

  return generateFile(
    { dir, filename: "security_env.ex", content },
    "add_auth_security_env_module",
  );
};

const add_auth_security_env_test = async ({
  LibDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  ApiNameSnake,
}: ApiAppData) => {
  const dir = join(LibDir, "test/utils"),
    content = `defmodule ${AppNameCamel}.SecurityEnvTest do
  use ExUnit.Case, async: true

  alias ${AppNameCamel}.SecurityEnv
  alias ${AppNameCamel}.Utils.{Env, RemoteIp}

  test "Env reads ints and bools, falling back on unset or blank" do
    assert Env.int(%{"N" => "5"}, "N", 10) == 5
    assert Env.int(%{"N" => ""}, "N", 10) == 10
    assert Env.bool(%{"B" => "false"}, "B", true) == false
    assert Env.bool(%{}, "B", true) == true
  end

  test "RemoteIp formats tuples, strings and nil" do
    assert RemoteIp.to_string({127, 0, 0, 1}) == "127.0.0.1"
    assert RemoteIp.to_string("10.0.0.1") == "10.0.0.1"
    assert RemoteIp.to_string(nil) == ""
  end

  test "defaults with an empty env" do
    config = SecurityEnv.config(%{})

    assert config[:${AppNameSnake}_${ApiNameSnake}][:sign_in_lockout] == [
             attempts: 10,
             window_minutes: 15,
             minutes: 15
           ]

    assert config[:ithibati][:session_validity] == {30, :minute}
    assert config[:${AppNameSnake}][${ApiNameCamel}.Accounts.SessionRotation] == [max_hours: 12]
    assert config[:${AppNameSnake}][:allow_email_codes] == true
    refute Keyword.has_key?(config[:${AppNameSnake}], :require_2fa)
    refute Keyword.has_key?(config, :${AppNameSnake}_${ApiNameSnake}_db)
  end

  test "env values override, and a required missing key raises" do
    config =
      SecurityEnv.config(%{
        "SIGN_IN_LOCKOUT_ATTEMPTS" => "0",
        "REQUIRE_2FA" => "true",
        "ALLOW_EMAIL_CODES" => "false",
        "OAUTH_TOKEN_KEY" => "a2V5"
      })

    assert config[:${AppNameSnake}_${ApiNameSnake}][:sign_in_lockout][:attempts] == 0
    assert config[:${AppNameSnake}][:require_2fa] == true
    assert config[:${AppNameSnake}][:allow_email_codes] == false
    assert config[:${AppNameSnake}_${ApiNameSnake}_db] == [oauth_token_key: "a2V5"]
    assert_raise RuntimeError, fn -> SecurityEnv.config(%{}, key_required: true) end
  end
end
`;

  return generateFile(
    { dir, filename: "security_env_test.exs", content },
    "add_auth_security_env_test",
  );
};

/** Writes every file of this part of auth */
const add_auth_security_env = (appData: ApiAppData) =>
  Promise.all([add_auth_security_env_module(appData), add_auth_security_env_test(appData)]);

export { add_auth_security_env, add_auth_security_env_module, add_auth_security_env_test };
