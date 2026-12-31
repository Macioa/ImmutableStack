/**
 * Writes the auth app's ResponseBodies module: the typed JSON success bodies its controllers answer with.
 *
 * @module generators/add_auth/add_auth_response_bodies
 * @example
 * ```ts
 * import { add_auth_response_bodies } from "@/generators/add_auth/add_auth_response_bodies";
 * add_auth_response_bodies(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_response_bodies = async ({
  AuthLibDir,
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(AuthLibDir, "controllers"),
      filename: "response_bodies.ex",
      content: `defmodule ${ApiNameCamel}.ResponseBodies do
  @moduledoc """
  The typed JSON success bodies the auth API answers with. Each payload's type lives with the
  function that builds it (\`${ApiNameCamel}.Accounts\`, \`${ApiNameCamel}.Accounts.TwoFactor\`, ...); this module
  types the envelopes around them. Error bodies are \`ImmSpecNSwag.ImmErrorBody\`.

  ## Examples

      json(conn, ${ApiNameCamel}.ResponseBodies.status("sent"))
      # => {"status": "sent"}
      json(conn, ${ApiNameCamel}.ResponseBodies.data(Accounts.list_accounts(user)))
      # => {"data": [...]}
  """
  alias ${ApiNameCamel}.Accounts.{ChangeText, TwoFactor}

  @type status_body :: %{status: String.t()}
  @type email_status_body :: %{status: String.t(), email: String.t()}
  @type health_body :: %{name: String.t(), status: String.t()}
  @type needs_setup_body :: %{needs_setup: boolean()}
  @type link_token_body :: %{token: String.t()}
  @type totp_setup_body :: %{secret: String.t(), uri: String.t()}
  @type recovery_remaining_body :: %{remaining: non_neg_integer()}
  @type recovery_codes_body :: %{recovery_codes: [String.t()]}
  @type expires_in_body :: %{expires_in: pos_integer()}

  @typedoc "A passkey as the API shows it."
  @type passkey_body :: %{
          id: Ecto.UUID.t(),
          label: String.t() | nil,
          last_used_at: DateTime.t() | nil,
          inserted_at: DateTime.t()
        }

  @typedoc "A pending invitation as the API shows it."
  @type invitation_body :: %{
          id: Ecto.UUID.t(),
          email: String.t() | nil,
          note: String.t() | nil,
          expires_at: DateTime.t()
        }

  @typedoc "A new invitation, with the token its link carries."
  @type created_invitation_body :: %{
          id: Ecto.UUID.t(),
          email: String.t() | nil,
          note: String.t() | nil,
          expires_at: DateTime.t(),
          token: String.t()
        }

  @typedoc "A provider account linked to the user."
  @type oauth_account_body :: %{
          id: Ecto.UUID.t(),
          provider: String.t(),
          provider_email: String.t() | nil,
          inserted_at: DateTime.t()
        }

  @typedoc "An account's own second-factor requirement."
  @type account_two_factor_body :: %{id: Ecto.UUID.t(), require_2fa: boolean()}

  @typedoc "Extra fields a first sign-in adds, such as freshly issued recovery codes."
  @type sign_in_extra :: %{optional(:recovery_codes) => [String.t()]}

  @type two_factor_body :: %{
          required(:two_factor) => TwoFactor.challenge_payload(),
          optional(:recovery_codes) => [String.t()]
        }

  @type signed_in_body :: %{
          required(:data) => ${ApiNameCamel}.UserJSON.user_payload(),
          optional(:recovery_codes) => [String.t()]
        }

  @typedoc "An access token grant, or %{} when the session is gone."
  @type grant :: %{access_token: String.t(), expires_in: pos_integer()} | %{}

  @type bearer_body :: %{
          optional(:access_token) => String.t(),
          optional(:expires_in) => pos_integer(),
          required(:token_type) => String.t()
        }

  @type oauth_error_body :: %{required(:error) => String.t(), optional(:error_description) => String.t()}

  @doc "Wraps a payload, or a list of them, as the API's data envelope."
  @spec data(payload) :: %{data: payload} when payload: term()
  def data(payload), do: %{data: payload}

  @doc "A bare status, e.g. sent, reset or revoked."
  @spec status(String.t()) :: status_body()
  def status(status), do: %{status: status}

  @doc "A status with the email it applies to."
  @spec email_status(String.t(), String.t()) :: email_status_body()
  def email_status(status, email), do: %{status: status, email: email}

  @doc "The API app's health check."
  @spec health(String.t()) :: health_body()
  def health(name), do: %{name: name, status: "ok"}

  @doc "Whether the first account still has to be claimed."
  @spec needs_setup(boolean()) :: needs_setup_body()
  def needs_setup(needs_setup), do: %{needs_setup: needs_setup}

  @doc "A token that links an OAuth account to the signed-in user."
  @spec link_token(String.t()) :: link_token_body()
  def link_token(token), do: %{token: token}

  @doc "A new authenticator secret and its otpauth URI."
  @spec totp_setup(String.t(), String.t()) :: totp_setup_body()
  def totp_setup(secret, uri), do: %{secret: secret, uri: uri}

  @doc "How many recovery codes are left."
  @spec recovery_remaining(non_neg_integer()) :: recovery_remaining_body()
  def recovery_remaining(remaining), do: %{remaining: remaining}

  @doc "Freshly issued recovery codes, shown once."
  @spec recovery_codes([String.t()]) :: recovery_codes_body()
  def recovery_codes(codes), do: %{recovery_codes: codes}

  @doc "A sign-in that stops for a second factor."
  @spec two_factor(TwoFactor.challenge_payload(), sign_in_extra()) :: two_factor_body()
  def two_factor(challenge, extra \\\\ %{}), do: Map.put(extra, :two_factor, challenge)

  @doc "A finished sign-in: the user, plus any first sign-in extras."
  @spec signed_in(%{data: ${ApiNameCamel}.UserJSON.user_payload()}, sign_in_extra()) :: signed_in_body()
  def signed_in(user_body, extra \\\\ %{}), do: Map.merge(user_body, extra)

  @doc "Why a locked user's sign-in is refused, and what they need to appeal it."
  @spec user_locked(map(), sign_in_extra()) :: map()
  def user_locked(locked, extra \\\\ %{}),
    do: Map.merge(extra, %{error: "This user is locked", locked: lock(locked)})

  @doc "Why a login is locked, with the token that can only appeal it."
  @spec lock(map()) :: map()
  def lock(locked), do: Map.update!(locked, :appeal, &appeal/1)

  @doc "One page of a list, with how many rows there are in all."
  @spec page([map()], non_neg_integer()) :: %{data: [map()], total: non_neg_integer()}
  def page(rows, total), do: %{data: rows, total: total}

  @doc "An appeal as the person who made it sees it."
  def appeal(nil), do: nil

  def appeal(appeal),
    do: Map.take(appeal, [:id, :message, :status, :decision_reason, :decided_at, :inserted_at])

  @doc "An appeal as the admins who decide it see it."
  def account_appeal(%{log: log, user: user} = appeal),
    do:
      Map.merge(appeal(appeal), %{
        user_id: appeal.user_id,
        email: user && user.email,
        change: ChangeText.sentence(log),
        reason: log.reason
      })

  @doc "What an admin changed, as the person it is about sees it. It never says which admin."
  def notice(%{log: log} = notice, appealable?, appeal),
    do: %{
      id: notice.id,
      change: ChangeText.sentence(log, notice.user_id),
      made_by: ChangeText.made_by(log),
      reason: log.reason,
      appealable: appealable?,
      dismissable: log.action == "member_removed",
      appeal: appeal(appeal),
      inserted_at: notice.inserted_at
    }

  @doc "A log entry, for admins."
  def admin_log(log),
    do:
      log
      |> Map.take([:id, :action, :actor_email, :actor_role, :target_email, :reason, :inserted_at])
      |> Map.put(:change, ChangeText.sentence(log))

  @doc "A grant in OAuth's token response form."
  @spec bearer(grant()) :: bearer_body()
  def bearer(grant), do: Map.put(grant, :token_type, "Bearer")

  @doc "How long the rotated access cookie lives."
  @spec expires_in(pos_integer()) :: expires_in_body()
  def expires_in(seconds), do: %{expires_in: seconds}

  @doc "The fields of a passkey the API shows."
  @spec passkey(map()) :: passkey_body()
  def passkey(key), do: Map.take(key, [:id, :label, :last_used_at, :inserted_at])

  @doc "The fields of an invitation the API shows."
  @spec invitation(map()) :: invitation_body()
  def invitation(invitation), do: Map.take(invitation, [:id, :email, :note, :expires_at])

  @doc "A new invitation with its link token."
  @spec created_invitation(map()) :: created_invitation_body()
  def created_invitation(invitation),
    do: Map.take(invitation, [:id, :email, :note, :expires_at, :token])

  @doc "The fields of a linked provider account the API shows."
  @spec oauth_account(map()) :: oauth_account_body()
  def oauth_account(token), do: Map.take(token, [:id, :provider, :provider_email, :inserted_at])

  @doc "An account's own second-factor requirement."
  @spec account_two_factor(map()) :: account_two_factor_body()
  def account_two_factor(account), do: Map.take(account, [:id, :require_2fa])

  @doc "An OAuth error body, with a description when given."
  @spec oauth_error(String.t(), String.t() | nil) :: oauth_error_body()
  def oauth_error(error, description),
    do: Map.reject(%{error: error, error_description: description}, &is_nil(elem(&1, 1)))
end
`,
    },
    "add_auth_response_bodies",
  );

export { add_auth_response_bodies };
