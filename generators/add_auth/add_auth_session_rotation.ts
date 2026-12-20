/**
 * Writes the SessionRotation module: refresh token rotation and reuse detection on top of Ithibati sessions, which leave rotation to the app.
 *
 * @module generators/add_auth/add_auth_session_rotation
 * @example
 * ```ts
 * import { add_auth_session_rotation } from "@/generators/add_auth/add_auth_session_rotation";
 * add_auth_session_rotation(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_session_rotation = async ({
  AuthLibDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    content = `defmodule ${ApiNameCamel}.Accounts.SessionRotation do
  @moduledoc """
  Refresh token rotation on top of Ithibati sessions.

  Ithibati stores each session as a SHA-256 digest and leaves rotation to the app. Each row
  here records one session token's digest, the family of tokens from the same sign-in, and
  when it was traded for a new one. Trading a token issues a new Ithibati session in the same
  family and deletes the old one. A consumed token that comes back after the grace window
  revokes every session in its family.

  Sessions end two ways: idle, when no refresh comes within Ithibati's \`session_validity\`
  (env SESSION_IDLE_MINUTES), and absolute, when the family's first sign-in is older than
  \`max_hours\` (env SESSION_MAX_HOURS); then the whole family is revoked.

  ## Examples

      token = ${ApiNameCamel}.Accounts.SessionRotation.start(user)
      {:ok, new_token, ^user} = ${ApiNameCamel}.Accounts.SessionRotation.rotate(token)
      {:error, :reused} = ${ApiNameCamel}.Accounts.SessionRotation.rotate(token)

  A session from before rotation existed has no row: it starts a family when first traded.

  The family also holds the account its access tokens act in (Ithibati leaves scopes to the
  app). \`select_account/4\` sets it for every token in the family, and rotation carries it on.
  """
  use Ecto.Schema

  import Ecto.Query

  alias Ithibati.Identity.Sessions
  alias Ithibati.Web.Gate

  alias ${ApiNameCamel}.Accounts

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  schema "session_rotations" do
    field(:token_hash, :binary)
    field(:family_id, :binary_id)
    field(:user_id, :binary_id)
    field(:consumed_at, :utc_datetime_usec)
    field(:account_id, :binary_id)
    field(:account_scope, :string)

    timestamps(type: :utc_datetime_usec, updated_at: false)
  end

  @doc "The digest Ithibati keeps for a session token (SHA-256)."
  def digest(token), do: :crypto.hash(:sha256, token)

  @doc "Seconds a consumed token may be replayed without revoking its family (config :grace, default 30)."
  def grace, do: Application.get_env(:${AppNameSnake}, __MODULE__, [])[:grace] || 30

  @doc "Hours a sign-in lasts however active it is (config :max_hours, default 12)."
  def max_hours, do: Application.get_env(:${AppNameSnake}, __MODULE__, [])[:max_hours] || 12

  @doc "Whether a family's first sign-in is older than max_hours/0."
  def expired_family?(family_id),
    do:
      from(r in __MODULE__, where: r.family_id == ^family_id, select: min(r.inserted_at))
      |> Repo.one()
      |> started_before?(DateTime.add(DateTime.utc_now(), -max_hours(), :hour))

  defp started_before?(nil, _cutoff), do: false
  defp started_before?(started, cutoff), do: DateTime.compare(started, cutoff) == :lt

  @doc "Issues a session token that opens a new family and returns it."
  def start(user),
    do: user |> Sessions.generate_session_token() |> track(user, Ecto.UUID.generate())

  @doc """
  Trades a session token for a new one in the same family.

  Returns \`{:ok, new_token, user}\`, \`{:error, :rotated}\` for a token consumed within the grace
  window (a parallel refresh), \`{:error, :reused}\` after revoking the family, or \`:error\`.
  """
  def rotate(token) when is_binary(token) do
    token |> digest() |> find() |> trade(token)
  end

  def rotate(_token), do: :error

  @doc """
  Sets the account (nil clears it) and scope for the family of a session token, starting a
  family for a session that has none. Check membership before calling.
  """
  def select_account(token, user, account_id, scope) when is_binary(token) do
    row = token |> digest() |> find() || Repo.insert!(new_row(token, user, Ecto.UUID.generate(), %{}))

    Repo.update_all(from(r in __MODULE__, where: r.family_id == ^row.family_id),
      set: [account_id: account_id, account_scope: account_id && scope]
    )

    :ok
  end

  @doc "The account_id and scope stored for a session token's family, or %{}."
  def account(token) when is_binary(token) do
    case token |> digest() |> find() do
      %{account_id: id, account_scope: scope} when is_binary(id) -> %{"account_id" => id, "scope" => scope}
      _none -> %{}
    end
  end

  def account(_token), do: %{}

  @doc "Revokes every session in the family of a token and returns their digests."
  def revoke_family(family_id) do
    digests =
      Repo.all(from(r in __MODULE__, where: r.family_id == ^family_id, select: r.token_hash))

    Repo.delete_all(from(s in Ithibati.Session, where: s.token_hash in ^digests))
    Repo.delete_all(from(r in __MODULE__, where: r.family_id == ^family_id))
    digests
  end

  defp find(hash), do: Repo.one(from(r in __MODULE__, where: r.token_hash == ^hash))

  defp trade(nil, token), do: token |> Accounts.get_user_by_session_token() |> adopt(token)

  defp trade(%__MODULE__{consumed_at: nil} = row, token) do
    case expired_family?(row.family_id) do
      true ->
        revoke_family(row.family_id)
        :error

      false ->
        token |> Accounts.get_user_by_session_token() |> swap(row, token)
    end
  end

  defp trade(%__MODULE__{} = row, _token),
    do: if(within_grace?(row), do: {:error, :rotated}, else: reused(row))

  defp adopt(nil, _token), do: :error

  defp adopt(user, token) do
    row = Repo.insert!(new_row(token, user, Ecto.UUID.generate(), %{}))

    swap(user, row, token)
  end

  defp swap(nil, _row, _token), do: :error

  defp swap(user, row, token) do
    Repo.transaction(fn ->
      Sessions.delete_session_token(token)
      row |> Ecto.Changeset.change(consumed_at: DateTime.utc_now()) |> Repo.update!()
      user |> Sessions.generate_session_token() |> track(user, row.family_id, row)
    end)
    |> then(fn {:ok, new_token} -> {:ok, new_token, user} end)
  end

  defp reused(row) do
    digests = revoke_family(row.family_id)
    Gate.disconnect_sessions(${ApiNameCamel}.Endpoint, digests)
    {:error, :reused}
  end

  defp within_grace?(%{consumed_at: at}), do: DateTime.diff(DateTime.utc_now(), at) <= grace()

  defp track(token, user, family_id, from \\\\ %{}) do
    Repo.insert!(new_row(token, user, family_id, from))
    token
  end

  defp new_row(token, user, family_id, from) do
    %__MODULE__{
      token_hash: digest(token),
      family_id: family_id,
      user_id: user.id,
      account_id: Map.get(from, :account_id),
      account_scope: Map.get(from, :account_scope)
    }
  end
end
`;

  return generateFile(
    { dir, filename: "session_rotation.ex", content },
    "add_auth_session_rotation",
  );
};

export { add_auth_session_rotation };
