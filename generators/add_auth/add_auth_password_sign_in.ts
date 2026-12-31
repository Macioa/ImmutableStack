/**
 * Writes what every password sign-in checks (lockout, password, locked user, second factor), shared by
 * the browser, JSON and Swagger sign-ins.
 *
 * @module generators/add_auth/add_auth_password_sign_in
 * @example
 * ```ts
 * import { add_auth_password_sign_in } from "@/generators/add_auth/add_auth_password_sign_in";
 * await add_auth_password_sign_in(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const password_sign_in = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.PasswordSignIn do
  @moduledoc """
  What every password sign-in checks, in order: the lockout of the email and IP, the password, an
  admin's lock on the user and whether a second factor must follow. Someone locked who has a second
  factor is asked for it first, so a password alone never tells why they are locked. Each controller
  words the answer its own way.

  ## Examples

      ${ApiNameCamel}.Accounts.PasswordSignIn.check("ada@example.com", "a long password", conn.remote_ip)
  """
  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{SignInLockout, TwoFactor, User}

  @typedoc "Signed in, waiting for a second factor, or refused with a reason and its message."
  @type result ::
          {:ok, User.t()}
          | {:two_factor, User.t()}
          | {:error, :locked_out | {:user_locked, User.t()} | :invalid_credentials, String.t()}

  @doc "Checks an email and password from an IP, counting a wrong password against both."
  @spec check(String.t(), String.t(), :inet.ip_address() | nil) :: result()
  def check(email, password, remote_ip) do
    lock_keys = SignInLockout.keys(email, remote_ip)

    cond do
      SignInLockout.locked?(lock_keys) ->
        {:error, :locked_out, SignInLockout.message()}

      user = Accounts.get_user_by_email_and_password(email, password) ->
        accepted(user, lock_keys)

      true ->
        SignInLockout.failed(lock_keys)
        {:error, :invalid_credentials, "Invalid email or password"}
    end
  end

  defp accepted(%User{locked_at: %DateTime{}} = user, _lock_keys) do
    if TwoFactor.required?(user),
      do: {:two_factor, user},
      else: {:error, {:user_locked, user}, "This user is locked"}
  end

  defp accepted(user, lock_keys) do
    if TwoFactor.challenge?(user) do
      {:two_factor, user}
    else
      SignInLockout.succeeded(lock_keys)
      {:ok, user}
    end
  end
end
`;

/** Writes accounts/password_sign_in.ex */
const add_auth_password_sign_in = (appData: ApiAppData) =>
  generateFile(
    {
      dir: join(appData.AuthLibDir, "accounts"),
      filename: "password_sign_in.ex",
      content: password_sign_in(appData),
    },
    "add_auth_password_sign_in",
  );

export { add_auth_password_sign_in };
