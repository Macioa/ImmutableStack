/**
 * Writes the auth Elixir context and its schemas: accounts, users, tokens, notifier, email templates, email change, OAuth accounts and recovery.
 *
 * @module generators/add_auth/add_auth_accounts
 * @example
 * ```ts
 * import { add_auth_accounts_context } from "@/generators/add_auth/add_auth_accounts";
 * add_auth_accounts_context(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_accounts_context = async ({
  AuthLibDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = AuthLibDir,
    filename = "accounts.ex",
    content = `defmodule ${ApiNameCamel}.Accounts do
  @moduledoc """
  The Accounts context.

  ## Examples

      {:ok, user} = ${ApiNameCamel}.Accounts.register_user(%{email: "ada@example.com", password: "a long password"})
      ${ApiNameCamel}.Accounts.get_user_by_email_and_password("ada@example.com", "a long password")

  Everything someone changes for others takes \`by:\` and \`reason:\`, is logged and is emailed to them,
  see \`${ApiNameCamel}.Accounts.AdminLog\`.

  Changes to who is in an account are announced as {:account_members_changed, account_ids} on
  \`members_topic/0\`, for apps that count members, such as billing.
  """

  import Ecto.Query, warn: false
  import ${AppNameCamel}.Utils.Expiry, only: [unexpired: 1]
  alias Ithibati.Identity.Instance
  alias Ithibati.Identity.Sessions
  alias Ithibati.Web.Gate
  alias Phoenix.PubSub

  alias ${ApiNameCamel}.Accounts.SessionRotation

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias ${ApiNameCamel}.Accounts.{
    AccountInvitations,
    AdminLog,
    MemberLimit,
    Account,
    AccountMember,
    GroupTag,
    Offers,
    OAuthState,
    OAuthToken,
    User,
    UserAccess,
    UserToken,
    UserNotifier
  }

  @doc """
  Gets a user by email.

  ## Examples

      iex> get_user_by_email("foo@example.com")
      %User{}

      iex> get_user_by_email("unknown@example.com")
      nil

  """
  def get_user_by_email(email) when is_binary(email) do
    Repo.get_by(User, email: email)
  end

  @doc "The user with the id, or nil. Nil for a malformed id."
  def find_user(id) do
    case Ecto.UUID.cast(id) do
      {:ok, id} -> Repo.get(User, id)
      :error -> nil
    end
  end

  @doc """
  Gets a user by email and password.

  ## Examples

      iex> get_user_by_email_and_password("foo@example.com", "correct_password")
      %User{}

      iex> get_user_by_email_and_password("foo@example.com", "invalid_password")
      nil

  """
  def get_user_by_email_and_password(email, password) when is_binary(email) and is_binary(password) do
    user = Repo.get_by(User, email: email)
    if User.valid_password?(user, password), do: user
  end

  @doc """
  Gets a single user.

  Raises Ecto.NoResultsError if the User does not exist.

  ## Examples

      iex> get_user!(123)
      %User{}

      iex> get_user!(456)
      ** (Ecto.NoResultsError)

  """
  def get_user!(id), do: Repo.get!(User, id)

  @doc """
  Registers a user. With an \`:invitation\` token they also join the account it is for.

  ## Examples

      iex> register_user(%{field: value})
      {:ok, %User{}}

      iex> register_user(%{field: bad_value})
      {:error, %Ecto.Changeset{}}

  """
  def register_user(attrs, opts \\\\ []) do
    Ecto.Multi.new()
    |> Ecto.Multi.insert(:account, User.registration_changeset(%User{}, attrs))
    |> AccountInvitations.accept(opts[:invitation])
    |> claim_first_account()
    |> create_personal_account()
    |> Repo.transaction()
    |> case do
      {:ok, %{account: user} = changes} ->
        AccountInvitations.announce(changes)
        {:ok, user}

      {:error, _step, reason, _changes} ->
        {:error, reason}
    end
  end

  @doc """
  Appends the first-account claim to a multi whose \`:account\` step inserts a user.

  The first account becomes the admin holding the "invitations" and "admin" tags. With
  \`config :ithibati, initial_claim: :operator_code\` (prod) only a sign-up that
  carries the operator's proof claims; elsewhere the first sign-up of any kind does.
  """
  def claim_first_account(multi, authorization \\\\ nil) do
    if Instance.needs_setup?() and (authorization || not operator_claim?()) do
      multi
      |> Instance.claim(authorization: authorization)
      |> Ecto.Multi.insert(:admin, &%UserAccess{user_id: &1.account.id, tag_id: "invitations"})
      |> Ecto.Multi.insert(:admin_app, &%UserAccess{user_id: &1.account.id, tag_id: "admin"})
    else
      multi
    end
  end

  @doc "Whether the first account needs the operator code from the setup task."
  def operator_claim?, do: Application.get_env(:ithibati, :initial_claim, :open) == :operator_code

  @doc """
  Returns an %Ecto.Changeset{} for tracking user changes.

  ## Examples

      iex> change_user_registration(user)
      %Ecto.Changeset{data: %User{}}

  """
  def change_user_registration(%User{} = user, attrs \\\\ %{}) do
    User.registration_changeset(user, attrs, hash_password: false, validate_email: false)
  end

  @doc """
  Returns an %Ecto.Changeset{} for changing the user email.

  ## Examples

      iex> change_user_email(user)
      %Ecto.Changeset{data: %User{}}

  """
  def change_user_email(user, attrs \\\\ %{}) do
    User.email_changeset(user, attrs, validate_email: false)
  end

  @doc """
  Emulates that the email will change without actually changing
  it in the database.

  ## Examples

      iex> apply_user_email(user, "valid password", %{email: ...})
      {:ok, %User{}}

      iex> apply_user_email(user, "invalid password", %{email: ...})
      {:error, %Ecto.Changeset{}}

  """
  def apply_user_email(user, password, attrs) do
    user
    |> User.email_changeset(attrs)
    |> User.validate_current_password(password)
    |> Ecto.Changeset.apply_action(:update)
  end

  @doc """
  Updates the user email using the given token.

  If the token matches, the user email is updated and the token is deleted.
  The confirmed_at date is also updated to the current time.
  """
  def update_user_email(user, token) do
    context = "change:#{user.email}"

    with {:ok, query} <- UserToken.verify_change_email_token_query(token, context),
         %UserToken{sent_to: email} <- Repo.one(query),
         {:ok, _} <- Repo.transaction(user_email_multi(user, email, context)) do
      :ok
    else
      _ -> :error
    end
  end

  defp user_email_multi(user, email, context) do
    changeset =
      user
      |> User.email_changeset(%{email: email})
      |> User.confirm_changeset()

    Ecto.Multi.new()
    |> Ecto.Multi.update(:user, changeset)
    |> Ecto.Multi.delete_all(:tokens, UserToken.by_user_and_contexts_query(user, [context]))
  end

  @doc ~S"""
  Delivers the update email instructions to the given user.

  ## Examples

      iex> deliver_user_update_email_instructions(user, current_email, &url(~p"/users/settings/confirm_email/#{&1}"))
      {:ok, %{to: ..., body: ...}}

  """
  def deliver_user_update_email_instructions(%User{} = user, current_email, update_email_url_fun)
      when is_function(update_email_url_fun, 1) do
    {encoded_token, user_token} = UserToken.build_email_token(user, "change:#{current_email}")

    Repo.insert!(user_token)
    UserNotifier.deliver_update_email_instructions(user, update_email_url_fun.(encoded_token))
  end

  @doc """
  Returns an %Ecto.Changeset{} for changing the user password.

  ## Examples

      iex> change_user_password(user)
      %Ecto.Changeset{data: %User{}}

  """
  def change_user_password(user, attrs \\\\ %{}) do
    User.password_changeset(user, attrs, hash_password: false)
  end

  @doc """
  Updates the user password.

  ## Examples

      iex> update_user_password(user, "valid password", %{password: ...})
      {:ok, %User{}}

      iex> update_user_password(user, "invalid password", %{password: ...})
      {:error, %Ecto.Changeset{}}

  """
  def update_user_password(user, password, attrs) do
    changeset =
      user
      |> User.password_changeset(attrs)
      |> User.validate_current_password(password)

    Ecto.Multi.new()
    |> Ecto.Multi.update(:user, changeset)
    |> Ecto.Multi.delete_all(:tokens, UserToken.by_user_and_contexts_query(user, :all))
    |> Repo.transaction()
    |> case do
      {:ok, %{user: user}} -> {:ok, user}
      {:error, :user, changeset, _} -> {:error, changeset}
    end
  end

  @doc """
  Changes the password, or sets the first one on a passkey-only account.

  Only an existing password has to be confirmed with the current one.
  """
  def set_user_password(%User{hashed_password: nil} = user, _current_password, attrs) do
    user |> User.password_changeset(attrs) |> Repo.update()
  end

  def set_user_password(user, current_password, attrs),
    do: update_user_password(user, current_password || "", attrs)

  @doc """
  Generates a session token that opens a new rotation family.
  """
  def generate_user_session_token(user), do: SessionRotation.start(user)

  @doc """
  Trades a session (refresh) token for a new one: {:ok, token, user}, {:error, :rotated | :reused} or :error.
  """
  def rotate_user_session_token(token), do: SessionRotation.rotate(token)

  @doc """
  Gets the user with the given signed token.
  """
  def get_user_by_session_token(token),
    do: token |> Sessions.get_user_by_session_token() |> unlocked()

  @doc "The user, or nil when there is none or an admin locked them."
  def unlocked(%User{locked_at: nil} = user), do: user
  def unlocked(_locked_or_missing), do: nil

  @doc """
  Deletes the signed token with the given context.
  """
  def delete_user_session_token(token), do: Sessions.delete_session_token(token)

  @doc """
  Revokes every session of the user and disconnects their sockets.
  """
  def revoke_all_user_sessions(user), do: user |> Sessions.revoke_all() |> disconnect_sessions()

  @doc "Disconnects the sockets of sessions whose rows are gone. Call it outside a transaction."
  def disconnect_sessions(digests), do: Gate.disconnect_sessions(${ApiNameCamel}.Endpoint, digests)

  @doc ~S"""
  Delivers the confirmation email instructions to the given user.

  ## Examples

      iex> deliver_user_confirmation_instructions(user, &url(~p"/users/confirm/#{&1}"))
      {:ok, %{to: ..., body: ...}}

      iex> deliver_user_confirmation_instructions(confirmed_user, &url(~p"/users/confirm/#{&1}"))
      {:error, :already_confirmed}

  """
  def deliver_user_confirmation_instructions(%User{} = user, confirmation_url_fun)
      when is_function(confirmation_url_fun, 1) do
    if user.confirmed_at do
      {:error, :already_confirmed}
    else
      {encoded_token, user_token} = UserToken.build_email_token(user, "confirm")
      Repo.insert!(user_token)
      UserNotifier.deliver_confirmation_instructions(user, confirmation_url_fun.(encoded_token))
    end
  end

  @doc """
  Confirms a user by the given token.

  If the token matches, the user account is marked as confirmed
  and the token is deleted.
  """
  def confirm_user(token) do
    with {:ok, query} <- UserToken.verify_email_token_query(token, "confirm"),
         %User{} = user <- Repo.one(query),
         {:ok, %{user: user}} <- Repo.transaction(confirm_user_multi(user)) do
      {:ok, user}
    else
      _ -> :error
    end
  end

  defp confirm_user_multi(user) do
    Ecto.Multi.new()
    |> Ecto.Multi.update(:user, User.confirm_changeset(user))
    |> Ecto.Multi.delete_all(:tokens, UserToken.by_user_and_contexts_query(user, ["confirm"]))
  end

  @doc ~S"""
  Delivers the reset password email to the given user.

  ## Examples

      iex> deliver_user_reset_password_instructions(user, &url(~p"/users/reset_password/#{&1}"))
      {:ok, %{to: ..., body: ...}}

  """
  def deliver_user_reset_password_instructions(%User{} = user, reset_password_url_fun)
      when is_function(reset_password_url_fun, 1) do
    {encoded_token, user_token} = UserToken.build_email_token(user, "reset_password")
    Repo.insert!(user_token)
    UserNotifier.deliver_reset_password_instructions(user, reset_password_url_fun.(encoded_token))
  end

  @doc """
  Gets the user by reset password token.

  ## Examples

      iex> get_user_by_reset_password_token("validtoken")
      %User{}

      iex> get_user_by_reset_password_token("invalidtoken")
      nil

  """
  def get_user_by_reset_password_token(token) do
    with {:ok, query} <- UserToken.verify_email_token_query(token, "reset_password"),
         %User{} = user <- Repo.one(query) do
      user
    else
      _ -> nil
    end
  end

  @doc """
  Resets the user password.

  ## Examples

      iex> reset_user_password(user, %{password: "new long password", password_confirmation: "new long password"})
      {:ok, %User{}}

      iex> reset_user_password(user, %{password: "valid", password_confirmation: "not the same"})
      {:error, %Ecto.Changeset{}}

  """
  def reset_user_password(user, attrs) do
    Ecto.Multi.new()
    |> Ecto.Multi.update(:user, User.password_changeset(user, attrs))
    |> Ecto.Multi.delete_all(:tokens, UserToken.by_user_and_contexts_query(user, :all))
    |> Repo.transaction()
    |> case do
      {:ok, %{user: user}} -> {:ok, user}
      {:error, :user, changeset, _} -> {:error, changeset}
    end
  end

  @doc """
  Grants an app tag to the user everywhere. Granting twice returns the existing grant.

  ## Options

    * \`:group\` - the tag is held through this access group
    * \`:granted_by\` - the \`%User{}\` granting it
    * \`:reason\`, \`:expires_at\`
  """
  def grant_access(%User{} = user, tag, opts \\\\ []) do
    attrs =
      Map.merge(grant_details(opts), %{
        user_id: user.id,
        tag_id: to_string(tag),
        group_id: opts[:group]
      })

    with {:ok, _grant} <-
           %UserAccess{} |> UserAccess.changeset(attrs) |> Repo.insert(on_conflict: :nothing),
         do: {:ok, user |> grants_query(tag, opts) |> Repo.one!()}
  end

  @doc "Who gave access, why and until when, from the options of a grant."
  def grant_details(opts),
    do: %{
      granted_by: opts[:granted_by] && opts[:granted_by].id,
      reason: opts[:reason],
      expires_at: opts[:expires_at]
    }

  @doc "Removes a grant made with the same \`:group\`. Returns \`{:ok, count}\`."
  def revoke_access(%User{} = user, tag, opts \\\\ []) do
    {count, _} = user |> grants_query(tag, opts) |> Repo.delete_all()
    {:ok, count}
  end

  defp grants_query(%User{id: user_id}, tag, opts) do
    from(ua in UserAccess, where: ua.user_id == ^user_id and ua.tag_id == ^to_string(tag))
    |> where(^through_group(opts[:group]))
  end

  defp through_group(nil), do: dynamic([ua], is_nil(ua.group_id))
  defp through_group(group), do: dynamic([ua], ua.group_id == ^group)

  @doc """
  The app tag and group ids the user holds, for the claims of an API access token. A tag granted
  through a group only counts while that group still contains it. Expired grants are left out, and
  so is access held in an account: a token says nothing about which account it is for.
  """
  def user_access(%User{} = user) do
    {tags, groups} =
      user
      |> effective_grants()
      |> select([ua], {ua.tag_id, ua.group_id})
      |> Repo.all()
      |> Enum.unzip()

    %{tags: Enum.uniq(tags), groups: groups |> Enum.reject(&is_nil/1) |> Enum.uniq()}
  end

  @doc """
  Returns true when the user holds any of the given app tags or groups.

  Grants made through a group only count while that group still contains the tag, and expired
  grants never count. Access held in an account is separate: see \`${ApiNameCamel}.Accounts.Reach\`.
  """
  def user_has_access?(%User{} = user, tags, groups) when is_list(tags) and is_list(groups) do
    user
    |> effective_grants()
    |> where([ua], ua.tag_id in ^tags or ua.group_id in ^groups)
    |> Repo.exists?()
  end

  defp effective_grants(%User{id: user_id}) do
    from(ua in unexpired(UserAccess),
      left_join: gt in GroupTag,
      on: gt.group_id == ua.group_id and gt.tag_id == ua.tag_id,
      where: ua.user_id == ^user_id,
      where: is_nil(ua.group_id) or not is_nil(gt.group_id)
    )
  end

  @doc """
  Adds the user to the account, when its plan has room for them. Takes the options of
  \`${ApiNameCamel}.Accounts.AdminLog.record/3\`, and \`:role\` ("member").
  """
  def add_account_member(%Account{id: id} = account, %User{} = user, opts) do
    AdminLog.record(:member_added, on_member(opts, account, user), fn _rows ->
      with {:ok, member} <- admit_member(id, user, opts[:role] || "member"),
           do: {:ok, member, %{role: member.role}}
    end)
  end

  defp on_member(opts, %Account{id: id} = account, user),
    do:
      Keyword.merge(opts,
        account: account,
        target: user,
        after: fn _result -> announce_members([id]) end
      )

  @doc """
  Adds someone back with the role and the access they held, from the details of the log entry of
  their removal. What the account no longer offers is left out.
  """
  def reinstate_member(%Account{id: id} = account, %User{} = user, held, opts) do
    AdminLog.record(:member_added, on_member(opts, account, user), fn _rows ->
      with false <- account_disabled?(id) && {:error, :account_disabled},
           {:ok, member} <- admit_member(id, user, held["role"] || "member"),
           do: {:ok, member, %{role: member.role, access: Offers.restore(id, user, held["access"])}}
    end)
  end

  @doc "Adds the user like \`add_account_member/3\`, for a transaction that announces it when it is done"
  def admit_member(account_id, %User{} = user, role \\\\ "member") do
    one_at_a_time([account_id], fn ->
      with :ok <- MemberLimit.allow(account_id, user.id), do: insert_member(account_id, user, role)
    end)
  end

  # Whoever joins or moves beneath the same root waits here, so two never take the last place
  defp one_at_a_time(account_ids, change) do

    Repo.transaction(fn ->
      hold_roots(account_ids)

      case change.() do
        {:ok, changed} -> changed
        {:error, reason} -> Repo.rollback(reason)
      end
    end)
  end

  defp root_id(account_id), do: List.last([account_id | ancestor_ids(account_id)])

  @doc "Holds the top account above each of these until the transaction ends, so nobody joins or moves beneath it meanwhile."
  def hold_roots(account_ids),
    do:
      account_ids
      |> Enum.map(&root_id/1)
      |> Enum.uniq()
      |> Enum.sort()
      |> Enum.each(&hold(Account, &1))

  @doc "Holds the user until the transaction ends."
  def hold_user(user_id), do: hold(User, user_id)

  # Writing the row unchanged keeps it until the transaction ends, on Postgres and SQLite alike
  defp hold(schema, id) do
    Repo.update_all(
      from(r in schema, where: r.id == ^id, update: [set: [updated_at: r.updated_at]]),
      []
    )
  end

  defp insert_member(id, user, role) do
    %AccountMember{}
    |> AccountMember.changeset(%{account_id: id, user_id: user.id, role: role})
    |> Repo.insert()
    |> case do
      {:error, %{errors: [{:account_id, {_, [{:constraint, :unique} | _]}} | _]}} ->
        {:error, :already_member}

      result ->
        result
    end
  end

  @doc "The topic account member changes are announced on."
  def members_topic, do: "auth:account_members"

  @doc "Announces that who is in these accounts changed"
  def announce_members(account_ids),
    do: PubSub.broadcast(${AppNameCamel}.PubSub, members_topic(), {:account_members_changed, account_ids})

  @doc "Removes the member and the access they hold from the account. The owner stays. Takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`."
  def remove_account_member(%Account{} = account, %User{} = user, opts),
    do:
      AdminLog.record(:member_removed, on_member(opts, account, user), fn rows ->
        leave(rows.account, rows.target)
      end)

  defp leave(%Account{owner_id: owner_id}, %User{id: owner_id}), do: {:error, :owner}

  defp leave(%Account{id: id}, %User{id: user_id}) do
    held = %{role: direct_role(id, user_id), access: Offers.held_details(id, user_id)}

    case Repo.delete_all(member_query(id, user_id)) do
      {0, _} ->
        {:error, :inherited}

      {count, _} ->
        Repo.delete_all(Offers.held_from(id, user_id))
        {:ok, count, held}
    end
  end

  defp direct_role(id, user_id),
    do: id |> member_query(user_id) |> select([m], m.role) |> Repo.one()

  def direct_member?(account_id, %User{id: user_id}),
    do: account_id |> member_query(user_id) |> Repo.exists?()

  defp member_query(account_id, user_id),
    do: from(m in AccountMember, where: m.account_id == ^account_id and m.user_id == ^user_id)

  def list_direct_members(%Account{id: id}) do
    from(m in AccountMember,
      join: u in assoc(m, :user),
      where: m.account_id == ^id,
      order_by: u.email,
      select: %{user_id: u.id, email: u.email, role: m.role}
    )
    |> Repo.all()
  end

  @typedoc "An account member as \`list_members/1\` returns them."
  @type member_entry :: %{
          user_id: Ecto.UUID.t(),
          email: String.t(),
          role: String.t() | atom() | nil,
          admin: boolean(),
          inherited: boolean(),
          from_account_id: Ecto.UUID.t() | nil,
          from_account_name: String.t() | nil
        }

  @typedoc "An account the user can act in, as \`list_accounts/1\` returns it."
  @type account_entry :: %{
          id: Ecto.UUID.t(),
          name: String.t(),
          parent_account_id: Ecto.UUID.t() | nil,
          owner_id: Ecto.UUID.t() | nil,
          inserted_at: DateTime.t() | NaiveDateTime.t() | nil,
          updated_at: DateTime.t() | NaiveDateTime.t() | nil,
          depth: non_neg_integer(),
          role: String.t() | atom() | nil,
          admin: boolean(),
          inherited: boolean()
        }

  @doc "A user just added as a direct, non-admin member, shaped like a \`list_members/1\` entry."
  @spec new_member_entry(%{role: String.t() | nil}, User.t()) :: member_entry()
  def new_member_entry(member, %User{} = user),
    do: %{
      user_id: user.id,
      email: user.email,
      role: member.role,
      admin: false,
      inherited: false,
      from_account_id: nil,
      from_account_name: nil
    }

  @doc """
  Direct members, then each ancestor's members who are not listed yet, with that ancestor's name. \`admin\` marks who holds
  account_admin here.
  """
  @spec list_members(Account.t()) :: [member_entry()]
  def list_members(%Account{id: id} = account) do
    admins = Offers.admins(id)
    ancestors = ancestor_ids(id)
    names = account_names(ancestors)
    direct = account |> list_direct_members() |> Enum.map(&member_entry(&1, nil, nil))

    inherited =
      Enum.flat_map(ancestors, fn ancestor_id ->
        %Account{id: ancestor_id}
        |> list_direct_members()
        |> Enum.map(&member_entry(&1, ancestor_id, names[ancestor_id]))
      end)

    (direct ++ inherited)
    |> Enum.uniq_by(& &1.user_id)
    |> Enum.map(&Map.put(&1, :admin, &1.user_id in admins))
  end

  defp member_entry(row, from_account_id, from_account_name),
    do:
      Map.merge(row, %{
        inherited: from_account_id != nil,
        from_account_id: from_account_id,
        from_account_name: from_account_name
      })

  defp account_names(ids),
    do: from(a in Account, where: a.id in ^ids, select: {a.id, a.name}) |> Repo.all() |> Map.new()

  @doc "The id of everyone in these accounts, once each: their members and owners"
  def people(account_ids) do
    members = from(m in AccountMember, where: m.account_id in ^account_ids, select: m.user_id)

    owners =
      from(a in Account,
        where: a.id in ^account_ids and not is_nil(a.owner_id),
        select: a.owner_id
      )

    Enum.uniq(Repo.all(members) ++ Repo.all(owners))
  end

  def max_account_depth, do: Application.get_env(:${AppNameSnake}, :account_max_depth, 10)

  def descendant_ids(account_id), do: Account.descendant_ids(account_id, max_account_depth())

  def ancestor_ids(account_id), do: Account.ancestor_ids(account_id, max_account_depth())

  @doc """
  The user's role in the account: its own, or the nearest one inherited from above. An account's
  owner counts as its owner even without a member row. Nobody has a role in a disabled account or
  beneath one.
  """
  def effective_role(%User{} = user, account_id) do
    chain = [account_id | ancestor_ids(account_id)]
    if any_disabled?(chain), do: nil, else: user |> memberships(chain) |> nearest_role(chain)
  end

  @doc "Whether the account or one above it is disabled."
  def account_disabled?(account_id), do: any_disabled?([account_id | ancestor_ids(account_id)])

  defp any_disabled?(ids),
    do: Repo.exists?(from(a in Account, where: a.id in ^ids and not is_nil(a.disabled_at)))

  @doc "The given account ids without the disabled ones and those beneath them."
  def active_ids(ids), do: ids -- Account.disabled_ids(max_account_depth())

  def account_member?(account_id, %User{} = user), do: effective_role(user, account_id) != nil

  defp memberships(%User{id: user_id}) do
    owned = from(a in Account, where: a.owner_id == ^user_id, select: a.id)
    joined = from(m in AccountMember, where: m.user_id == ^user_id)
    roles(owned, joined)
  end

  defp memberships(%User{id: user_id}, account_ids) do
    owned =
      from(a in Account, where: a.owner_id == ^user_id and a.id in ^account_ids, select: a.id)

    joined =
      from(m in AccountMember, where: m.user_id == ^user_id and m.account_id in ^account_ids)

    roles(owned, joined)
  end

  defp roles(owned, joined) do
    joined
    |> select([m], {m.account_id, m.role})
    |> Repo.all()
    |> Map.new()
    |> Map.merge(owned |> Repo.all() |> Map.new(&{&1, "owner"}))
  end

  defp nearest_role(roles, chain), do: Enum.find_value(chain, &Map.get(roles, &1))

  @doc "Creates an account owned by the user, beneath \`parent_account_id\` when given."
  def create_account(%User{} = owner, attrs) do
    name = attrs[:name] || attrs["name"]
    parent_id = attrs[:parent_account_id] || attrs["parent_account_id"]

    with :ok <- allow_parent(owner, parent_id),
         do: insert_account(owner, %{name: name, parent_account_id: parent_id, owner_id: owner.id})
  end

  defp allow_parent(_owner, nil), do: :ok

  defp allow_parent(owner, parent_id) do
    cond do
      not Offers.admin?(owner, parent_id) -> {:error, :forbidden}
      length(ancestor_ids(parent_id)) + 2 > max_account_depth() -> {:error, :too_deep}
      true -> :ok
    end
  end

  defp insert_account(owner, attrs) do
    Ecto.Multi.new()
    |> Ecto.Multi.insert(:account, Account.changeset(%Account{}, attrs))
    |> Ecto.Multi.insert(
      :member,
      &AccountMember.changeset(%AccountMember{}, %{
        account_id: &1.account.id,
        user_id: owner.id,
        role: "owner"
      })
    )
    |> Ecto.Multi.run(:admin, fn _repo, %{account: account} ->
      Offers.make_admin(account, owner)
    end)
    |> Repo.transaction()
    |> case do
      {:ok, %{account: account}} ->
        announce_members([account.id])
        {:ok, account}

      {:error, _step, changeset, _changes} -> {:error, changeset}
    end
  end

  @doc "Appends the new user's personal account to a multi whose \`:account\` step inserts a user."
  def create_personal_account(multi) do
    if Application.get_env(:${AppNameSnake}, :auto_create_account, true),
      do:
        Ecto.Multi.run(multi, :personal_account, fn _repo, %{account: user} ->
          create_account(user, %{name: personal_account_name(user)})
        end),
      else: multi
  end

  defp personal_account_name(%User{email: email}),
    do: email |> String.split("@") |> hd() |> String.slice(0, 120)

  @doc """
  Every account the user can act in: direct memberships and everything beneath them. Each
  account comes right before its own sub-accounts.
  """
  @spec list_accounts(User.t()) :: [account_entry()]
  def list_accounts(%User{} = user) do
    roles = memberships(user)
    admin_of = Offers.admin_reach(user)
    direct_ids = Map.keys(roles)
    ids = active_ids(Enum.uniq(direct_ids ++ Enum.flat_map(direct_ids, &descendant_ids/1)))

    from(a in Account, where: a.id in ^ids)
    |> Repo.all()
    |> Enum.map(&account_entry(&1, roles, admin_of))
    |> tree_order()
  end

  defp tree_order(entries) do
    by_id = Map.new(entries, &{&1.id, &1})
    Enum.sort_by(entries, &tree_path(&1, by_id))
  end

  defp tree_path(nil, _by_id), do: []

  defp tree_path(%{parent_account_id: parent_id} = entry, by_id),
    do: tree_path(by_id[parent_id], by_id) ++ [{entry.depth, String.downcase(entry.name), entry.id}]

  @doc "The same fields as \`list_accounts/1\`, for one account."
  @spec describe_account(User.t(), Account.t()) :: account_entry()
  def describe_account(%User{} = user, %Account{} = account),
    do: account_entry(account, memberships(user), Offers.admin_reach(user))

  defp account_entry(%Account{id: id} = account, roles, admin_of) do
    ancestors = ancestor_ids(id)

    %{
      id: id,
      name: account.name,
      parent_account_id: account.parent_account_id,
      owner_id: account.owner_id,
      inserted_at: account.inserted_at,
      updated_at: account.updated_at,
      depth: length(ancestors),
      role: nearest_role(roles, [id | ancestors]),
      admin: Map.has_key?(admin_of, id),
      inherited: not Map.has_key?(roles, id)
    }
  end

  @doc "Puts the accounts the user can act in and the app tags they hold on the struct, as sign-in responses render them."
  def put_accounts(%User{} = user),
    do: %{user | accounts: list_accounts(user), access_tags: app_tags(user)}

  defp app_tags(user), do: user |> user_access() |> Map.fetch!(:tags) |> Enum.map(&%{name: &1})

  @doc "The account when the user is an effective member of it, or nil."
  def get_account(%User{} = user, id) do
    with {:ok, id} <- Ecto.UUID.cast(id),
         %Account{} = account <- Repo.get(Account, id),
         true <- account_member?(id, user) do
      account
    else
      _ -> nil
    end
  end

  def account_exists?(id), do: Repo.exists?(from(a in Account, where: a.id == ^id))

  @doc "Renames the account. Takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`."
  def rename_account(%Account{id: id} = account, name, opts) do
    opts = Keyword.merge(opts, account: account, affected: fn _rows -> people([id]) end)

    AdminLog.record(:account_renamed, opts, fn %{account: %{name: old} = account} ->
      with {:ok, account} <- account |> Account.changeset(%{name: name}) |> Repo.update(),
           do: unless_same(account, old == account.name, %{from: old, to: account.name})
    end)
  end

  @doc "What a change answers \`${ApiNameCamel}.Accounts.AdminLog.record/3\`: unchanged when it left everything as it was."
  def unless_same(result, true, _details), do: {:unchanged, result}
  def unless_same(result, false, details), do: {:ok, result, details}

  @doc """
  Moves the account and everything beneath it, when the plan above has room for its people. \`nil\`
  makes it top-level. Takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.
  """
  def move_account(%Account{id: id, parent_account_id: old_parent_id} = account, new_parent_id, opts) do
    opts =
      Keyword.merge(opts,
        account: account,
        hold: List.wrap(new_parent_id),
        affected: fn _rows -> people(losing_or_gaining_by_move(id, new_parent_id)) end,
        after: fn _result -> announce_members([id | List.wrap(old_parent_id)]) end
      )

    AdminLog.record(:account_moved, opts, fn %{account: account} -> moved(account, new_parent_id) end)
  end

  defp moved(%Account{parent_account_id: old_parent_id} = account, new_parent_id) do
    names = [old_parent_id, new_parent_id] |> Enum.reject(&is_nil/1) |> account_names()
    details = %{from: names[old_parent_id], to: names[new_parent_id]}

    with :ok <- allow_move(account, new_parent_id),
         {:ok, moved} <-
           account |> Account.changeset(%{parent_account_id: new_parent_id}) |> Repo.update(),
         do: unless_same(moved, old_parent_id == moved.parent_account_id, details)
  end

  defp losing_or_gaining_by_move(id, new_parent_id) do
    above = Enum.flat_map(List.wrap(new_parent_id), &[&1 | ancestor_ids(&1)])
    [id | descendant_ids(id)] ++ ancestor_ids(id) ++ above
  end

  defp allow_move(_account, nil), do: :ok

  defp allow_move(%Account{id: id}, parent_id) do
    moved = [id | descendant_ids(id)]

    cond do
      parent_id in moved -> {:error, :cycle}
      deepest_level_after_move(id, parent_id) > max_account_depth() -> {:error, :too_deep}
      true -> MemberLimit.allow(parent_id, people(moved))
    end
  end

  defp deepest_level_after_move(id, parent_id),
    do: length(ancestor_ids(parent_id)) + 2 + Account.subtree_height(id, max_account_depth())

  @doc "Deletes an account with nothing beneath it. Its log stays. Takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`."
  def delete_account(%Account{id: id} = account, opts) do
    opts =
      Keyword.merge(opts,
        account: account,
        affected: fn _rows -> people([id | ancestor_ids(id)]) end,
        after: fn _result -> announce_members([id | List.wrap(account.parent_account_id)]) end
      )

    AdminLog.record(:account_deleted, opts, fn %{account: account} ->
      if Repo.exists?(from(a in Account, where: a.parent_account_id == ^id)),
        do: {:error, :has_children},
        else: Repo.delete(account)
    end)
  end

  @doc "Whether this is the only account the user is a direct member of."
  def last_account?(%User{} = user, %Account{id: id}),
    do: user |> memberships() |> Map.keys() == [id]

  @doc """
  Makes a direct member the owner, and an admin. The previous owner stays an admin and becomes a
  member. Transferring to the current owner changes nothing. Takes the options of
  \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.
  """
  def transfer_account_ownership(%Account{} = account, %User{} = new_owner, opts) do
    opts =
      Keyword.merge(opts,
        account: account,
        target: new_owner,
        affected: &[&1.account.owner_id, &1.target.id]
      )

    AdminLog.record(:account_transferred, opts, &transferred(&1.account, &1.target))
  end

  defp transferred(%Account{owner_id: id} = account, %User{id: id}), do: {:unchanged, account}

  defp transferred(%Account{} = account, new_owner) do
    old_owner = find_user(account.owner_id)

    with true <- direct_member?(account.id, new_owner) || {:error, :not_a_member},
         {:ok, account} <- swap_owner(account, new_owner),
         do: {:ok, account, %{from: old_owner && old_owner.email, to: new_owner.email}}
  end

  defp swap_owner(%Account{id: id, owner_id: owner_id} = account, new_owner) do
    Ecto.Multi.new()
    |> Ecto.Multi.update(:account, Account.changeset(account, %{owner_id: new_owner.id}))
    |> Ecto.Multi.update_all(:previous, member_query(id, owner_id), set: [role: "member"])
    |> Ecto.Multi.update_all(:owner, member_query(id, new_owner.id), set: [role: "owner"])
    |> Ecto.Multi.run(:admin, fn _repo, _changes -> Offers.make_admin(account, new_owner) end)
    |> Repo.transaction()
    |> case do
      {:ok, %{account: account}} -> {:ok, account}
      {:error, _step, reason, _changes} -> {:error, reason}
    end
  end

  @doc """
  Creates an OAuth state for CSRF protection.
  """
  def create_oauth_state(provider, state) do
    provider_string = to_string(provider)
    expires_at = DateTime.utc_now() |> DateTime.add(10, :minute) |> DateTime.truncate(:second)

    %OAuthState{}
    |> OAuthState.changeset(%{
      state: state,
      provider: provider_string,
      expires_at: expires_at
    })
    |> Repo.insert()
  end

  @doc """
  Validates and consumes an OAuth state.
  Returns :ok if valid, :error if invalid or expired.
  """
  def validate_oauth_state(state, provider) do
    provider_string = to_string(provider)
    now = DateTime.utc_now()

    case Repo.get_by(OAuthState, state: state, provider: provider_string) do
      nil ->
        :error

      oauth_state ->
        if DateTime.compare(oauth_state.expires_at, now) == :gt do
          Repo.delete(oauth_state)
          :ok
        else
          Repo.delete(oauth_state)
          :error
        end
    end
  end

  @doc """
  Cleans up expired OAuth states.
  """
  def cleanup_expired_oauth_states do
    now = DateTime.utc_now()

    from(os in OAuthState, where: os.expires_at < ^now)
    |> Repo.delete_all()
  end

  @doc """
  Stores or updates an OAuth token for a user.
  """
  def upsert_oauth_token(user, provider, attrs) do
    if is_nil(user.id) do
      {:error, "User ID is nil - user must be saved before storing OAuth token"}
    else
      provider_string = to_string(provider)

      case Repo.get_by(OAuthToken, user_id: user.id, provider: provider_string) do
        nil ->
          %OAuthToken{}
          |> OAuthToken.changeset(Map.merge(attrs, %{user_id: user.id, provider: provider_string}))
          |> Repo.insert()

        oauth_token ->
          oauth_token
          |> OAuthToken.changeset(attrs)
          |> Repo.update()
      end
    end
  end

  @doc """
  Gets an OAuth token for a user and provider.
  """
  def get_oauth_token(user, provider) do
    provider_string = to_string(provider)
    Repo.get_by(OAuthToken, user_id: user.id, provider: provider_string)
  end

  @doc """
  Gets a user by OAuth provider and provider user ID.
  Returns the user if found, nil otherwise.
  """
  def get_user_by_oauth_provider(provider, provider_user_id) do
    provider_string = to_string(provider)

    from(ot in OAuthToken,
      where: ot.provider == ^provider_string and ot.provider_user_id == ^provider_user_id,
      join: u in assoc(ot, :user),
      select: u
    )
    |> Repo.one()
  end

  @doc """
  Deletes an OAuth token for a user and provider.
  """
  def delete_oauth_token(user, provider) do
    provider_string = to_string(provider)

    case Repo.get_by(OAuthToken, user_id: user.id, provider: provider_string) do
      nil -> {:ok, nil}
      oauth_token -> Repo.delete(oauth_token)
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_accounts_context");
};

const add_auth_user_schema = async ({ AuthLibDir, AppNameCamel, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "user.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.User do
  @moduledoc """
  Ecto schema for a user (through Ithibati): email, hashed password, confirmation and the
  changesets for registering and changing them.

  ## Examples

      %${ApiNameCamel}.Accounts.User{}
      |> ${ApiNameCamel}.Accounts.User.registration_changeset(%{email: "ada@example.com", password: "a long password"})
      ${ApiNameCamel}.Accounts.User.valid_password?(user, "a long password")

  Passwords are hashed in the changeset rather than in Ecto.Changeset.prepare_changes/2,
  so the database transaction stays short.
  """
  use Ecto.Schema
  use Ithibati.Schema.User,
    identifier: :email,
    format: Ithibati.Schema.Identifier.email_format(),
    unique_index: false

  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{Account, UserAccess}

  @primary_key {:id, :binary_id, autogenerate: false, read_after_writes: true}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          email: String.t() | nil,
          hashed_password: String.t() | nil,
          confirmed_at: DateTime.t() | nil,
          locked_at: DateTime.t() | nil,
          two_factor_enabled: boolean(),
          totp_secret: binary() | nil,
          totp_enabled_at: DateTime.t() | nil,
          totp_last_used_at: DateTime.t() | nil,
          email_otp_enabled_at: DateTime.t() | nil,
          access_entries: [UserAccess.t()] | nil,
          accounts: [Account.t()] | nil,
          access_tags: [map()] | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  schema "users" do
    ithibati_account()
    field :password, :string, virtual: true, redact: true
    field :hashed_password, :string, redact: true
    field :current_password, :string, virtual: true, redact: true
    field :confirmed_at, :utc_datetime
    field :locked_at, :utc_datetime

    field :two_factor_enabled, :boolean, default: false
    field :totp_secret, :binary, redact: true
    field :totp_enabled_at, :utc_datetime
    field :totp_last_used_at, :utc_datetime
    field :email_otp_enabled_at, :utc_datetime

    field :access_tags, {:array, :map}, virtual: true, default: []

    has_many :access_entries, UserAccess, foreign_key: :user_id
    has_many :accounts, Account, foreign_key: :owner_id

    timestamps(type: :utc_datetime)
  end

  @doc """
  A user changeset for registration.

  It is important to validate the length of both email and password.
  Otherwise databases may truncate the email without warnings, which
  could lead to unpredictable or insecure behaviour. Long passwords may
  also be very expensive to hash for certain algorithms.

  ## Options

    * :hash_password - Hashes the password so it can be stored securely
      in the database and ensures the password field is cleared to prevent
      leaks in the logs. If password hashing is not needed and clearing the
      password field is not desired (like when using this changeset for
      validations on a LiveView form), this option can be set to false.
      Defaults to true.

    * :validate_email - Validates the uniqueness of the email, in case
      you don't want to validate the uniqueness of the email (like when
      using this changeset for validations on a LiveView form before
      submitting the form), this option can be set to false.
      Defaults to true.
  """
  def registration_changeset(user, attrs, opts \\\\ []) do
    user
    |> cast(attrs, [:email, :password])
    |> validate_email(opts)
    |> validate_password(opts)
  end

  defp validate_email(changeset, opts) do
    changeset
    |> validate_required([:email])
    |> validate_format(:email, ~r/^[^\\s]+@[^\\s]+$/, message: "must have the @ sign and no spaces")
    |> validate_length(:email, max: 160)
    |> maybe_validate_unique_email(opts)
  end

  defp validate_password(changeset, opts) do
    changeset
    |> validate_required([:password])
    |> validate_length(:password, min: 12, max: 72)
    |> maybe_hash_password(opts)
  end

  defp maybe_hash_password(changeset, opts) do
    hash_password? = Keyword.get(opts, :hash_password, true)
    password = get_change(changeset, :password)

    if hash_password? && password && changeset.valid? do
      changeset
      |> put_change(:hashed_password, Pbkdf2.hash_pwd_salt(password, rounds: pbkdf2_rounds()))
      |> delete_change(:password)
    else
      changeset
    end
  end

  defp pbkdf2_rounds, do: Application.get_env(:pbkdf2_elixir, :rounds, 210_000)

  defp maybe_validate_unique_email(changeset, opts) do
    if Keyword.get(opts, :validate_email, true) do
      changeset
      |> unsafe_validate_unique(:email, ${AppNameCamel}.AuthRepo)
      |> unique_constraint(:email)
    else
      changeset
    end
  end

  @doc """
  A user changeset for changing the email.

  It requires the email to change otherwise an error is added.
  """
  def email_changeset(user, attrs, opts \\\\ []) do
    user
    |> cast(attrs, [:email])
    |> validate_email(opts)
    |> case do
      %{changes: %{email: _}} = changeset -> changeset
      %{} = changeset -> add_error(changeset, :email, "did not change")
    end
  end

  @doc """
  A user changeset for changing the password.

  ## Options

    * :hash_password - Hashes the password so it can be stored securely
      in the database and ensures the password field is cleared to prevent
      leaks in the logs. If password hashing is not needed and clearing the
      password field is not desired (like when using this changeset for
      validations on a LiveView form), this option can be set to false.
      Defaults to true.
  """
  def password_changeset(user, attrs, opts \\\\ []) do
    user
    |> cast(attrs, [:password])
    |> validate_confirmation(:password, message: "does not match password")
    |> validate_password(opts)
  end

  @doc """
  Confirms the account by setting confirmed_at.
  """
  def confirm_changeset(user) do
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    change(user, confirmed_at: now)
  end

  @doc """
  Verifies the password.

  If there is no user or the user doesn't have a password, we call
  Pbkdf2.no_user_verify/1 to avoid timing attacks.
  """
  def valid_password?(%${ApiNameCamel}.Accounts.User{hashed_password: hashed_password}, password)
      when is_binary(hashed_password) and byte_size(password) > 0 do
    Pbkdf2.verify_pass(password, hashed_password)
  end

  def valid_password?(_, _) do
    Pbkdf2.no_user_verify(rounds: pbkdf2_rounds())
    false
  end

  @doc """
  Validates the current password otherwise adds an error to the changeset.
  """
  def validate_current_password(changeset, password) do
    changeset = cast(changeset, %{current_password: password}, [:current_password])

    if valid_password?(changeset.data, password) do
      changeset
    else
      add_error(changeset, :current_password, "is not valid")
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_schema");
};

const add_auth_user_token = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "user_token.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.UserToken do
  @moduledoc """
  Ecto schema for session and email tokens: builds them and the queries that verify them.

  ## Examples

      {token, user_token} = ${ApiNameCamel}.Accounts.UserToken.build_session_token(user)
      {:ok, query} = ${ApiNameCamel}.Accounts.UserToken.verify_session_token_query(token)

  @reset_password_validity_in_days is kept short, since someone with access to the email
  may take over the account.
  """
  use Ecto.Schema
  import Ecto.Query
  alias ${ApiNameCamel}.Accounts.UserToken

  @foreign_key_type :binary_id

  @hash_algorithm :sha256
  @rand_size 32

  @reset_password_validity_in_days 1
  @confirm_validity_in_days 7
  @change_email_validity_in_days 7
  @session_validity_in_days 60

  schema "users_tokens" do
    field :token, :binary
    field :context, :string
    field :sent_to, :string
    belongs_to :user, ${ApiNameCamel}.Accounts.User

    timestamps(type: :utc_datetime, updated_at: false)
  end

  @doc """
  Generates a token that will be stored in a signed place,
  such as session or cookie. As they are signed, those
  tokens do not need to be hashed.

  The reason why we store session tokens in the database, even
  though Phoenix already provides a session cookie, is because
  Phoenix' default session cookies are not persisted, they are
  simply signed and potentially encrypted. This means they are
  valid indefinitely, unless you change the signing/encryption
  salt.

  Therefore, storing them allows individual user
  sessions to be expired. The token system can also be extended
  to store additional data, such as the device used for logging in.
  You could then use this information to display all valid sessions
  and devices in the UI and allow users to explicitly expire any
  session they deem invalid.
  """
  def build_session_token(user) do
    token = :crypto.strong_rand_bytes(@rand_size)
    {token, %UserToken{token: token, context: "session", user_id: user.id}}
  end

  @doc """
  Checks if the token is valid and returns its underlying lookup query.

  The query returns the user found by the token, if any.

  The token is valid if it matches the value in the database and it has
  not expired (after @session_validity_in_days).
  """
  def verify_session_token_query(token) do
    query =
      from token in by_token_and_context_query(token, "session"),
        join: user in assoc(token, :user),
        where: token.inserted_at > ago(@session_validity_in_days, "day"),
        select: user

    {:ok, query}
  end

  @doc """
  Builds a token and its hash to be delivered to the user's email.

  The non-hashed token is sent to the user email while the
  hashed part is stored in the database. The original token cannot be reconstructed,
  which means anyone with read-only access to the database cannot directly use
  the token in the application to gain access. Furthermore, if the user changes
  their email in the system, the tokens sent to the previous email are no longer
  valid.

  Users can easily adapt the existing code to provide other types of delivery methods,
  for example, by phone numbers.
  """
  def build_email_token(user, context) do
    build_hashed_token(user, context, user.email)
  end

  defp build_hashed_token(user, context, sent_to) do
    token = :crypto.strong_rand_bytes(@rand_size)
    hashed_token = :crypto.hash(@hash_algorithm, token)

    {Base.url_encode64(token, padding: false),
     %UserToken{
       token: hashed_token,
       context: context,
       sent_to: sent_to,
       user_id: user.id
     }}
  end

  @doc """
  Checks if the token is valid and returns its underlying lookup query.

  The query returns the user found by the token, if any.

  The given token is valid if it matches its hashed counterpart in the
  database and the user email has not changed. This function also checks
  if the token is being used within a certain period, depending on the
  context. The default contexts supported by this function are either
  "confirm", for account confirmation emails, and "reset_password",
  for resetting the password. For verifying requests to change the email,
  see verify_change_email_token_query/2.
  """
  def verify_email_token_query(token, context) do
    case Base.url_decode64(token, padding: false) do
      {:ok, decoded_token} ->
        hashed_token = :crypto.hash(@hash_algorithm, decoded_token)
        days = days_for_context(context)

        query =
          from token in by_token_and_context_query(hashed_token, context),
            join: user in assoc(token, :user),
            where: token.inserted_at > ago(^days, "day") and token.sent_to == user.email,
            select: user

        {:ok, query}

      :error ->
        :error
    end
  end

  defp days_for_context("confirm"), do: @confirm_validity_in_days
  defp days_for_context("reset_password"), do: @reset_password_validity_in_days

  @doc """
  Checks if the token is valid and returns its underlying lookup query.

  The query returns the user found by the token, if any.

  This is used to validate requests to change the user
  email. It is different from verify_email_token_query/2 precisely because
  verify_email_token_query/2 validates the email has not changed, which is
  the starting point by this function.

  The given token is valid if it matches its hashed counterpart in the
  database and if it has not expired (after @change_email_validity_in_days).
  The context must always start with "change:".
  """
  def verify_change_email_token_query(token, "change:" <> _ = context) do
    case Base.url_decode64(token, padding: false) do
      {:ok, decoded_token} ->
        hashed_token = :crypto.hash(@hash_algorithm, decoded_token)

        query =
          from token in by_token_and_context_query(hashed_token, context),
            where: token.inserted_at > ago(@change_email_validity_in_days, "day")

        {:ok, query}

      :error ->
        :error
    end
  end

  @doc """
  Returns the token struct for the given token value and context.
  """
  def by_token_and_context_query(token, context) do
    from UserToken, where: [token: ^token, context: ^context]
  end

  @doc """
  Gets all tokens for the given user for the given contexts.
  """
  def by_user_and_contexts_query(user, :all) do
    from t in UserToken, where: t.user_id == ^user.id
  end

  def by_user_and_contexts_query(user, [_ | _] = contexts) do
    from t in UserToken, where: t.user_id == ^user.id and t.context in ^contexts
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_token");
};

/** Themed HTML and plain-text bodies for every auth email */
const add_auth_email_template = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) =>
  generateFile(
    {
      dir: join(AuthLibDir, "accounts"),
      filename: "email_template.ex",
      content: `defmodule ${ApiNameCamel}.Accounts.EmailTemplate do
  @moduledoc """
  The HTML and plain-text bodies for every auth email, in the app's theme: navy
  surfaces, a cyan-to-purple accent and a glowing title. Email clients ignore
  stylesheets, so every style is inline and the layout is tables.

  Content is a map:
    * \`:heading\` - the title
    * \`:lines\` - paragraphs above the action
    * \`:action\` - \`{label, url}\` for a button, or nil
    * \`:code\` - a one-time code shown large, or nil
    * \`:footer\` - the small print under the card

  ## Examples

      ${ApiNameCamel}.Accounts.EmailTemplate.html("My App", "Your code is 123456")
      ${ApiNameCamel}.Accounts.EmailTemplate.text("My App", "Your code is 123456")
  """

  @navy "#0d0d1a"
  @surface "#1a1a2e"
  @card "#16213e"
  @cyan "#61dafb"
  @purple "#b300ff"
  @text "#e6fbff"
  @muted "#9fb3c8"
  @font "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

  @doc "The plain-text body of an email: app name, message, optional action link and code."
  def text(app, content) do
    [
      content.heading,
      "",
      Enum.join(content[:lines] || [], "\\n\\n"),
      text_action(content[:action]),
      text_code(content[:code]),
      "",
      content[:footer],
      "",
      "- #{app}"
    ]
    |> Enum.reject(&is_nil/1)
    |> Enum.join("\\n")
  end

  defp text_action({label, url}), do: "\\n#{label}:\\n#{url}"
  defp text_action(_none), do: nil
  defp text_code(nil), do: nil
  defp text_code(code), do: "\\n#{code}"

  @doc "The HTML body of an email: app name, message, optional action button and code."
  def html(app, content) do
    """
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="color-scheme" content="dark">
      <title>#{escape(content.heading)}</title>
    </head>
    <body style="margin:0;padding:0;background:#{@navy};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#{@navy};padding:32px 12px;">
        <tr><td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
            <tr><td style="height:3px;background:#{@cyan};background-image:linear-gradient(90deg,#{@cyan},#ff4500,#{@purple});border-radius:16px 16px 0 0;"></td></tr>
            <tr><td style="background:#{@card};background-image:linear-gradient(135deg,#{@surface} 0%,#{@card} 100%);border:1px solid rgba(97,218,251,0.35);border-top:0;border-radius:0 0 16px 16px;padding:36px 36px 32px;font-family:#{@font};color:#{@text};">
              <p style="margin:0 0 24px;text-align:center;font-size:12px;font-weight:600;letter-spacing:0.3em;text-transform:uppercase;color:#{@cyan};">#{escape(app)}</p>
              <h1 style="margin:0 0 20px;text-align:center;font-size:22px;font-weight:600;color:#{@text};text-shadow:0 0 12px rgba(97,218,251,0.6);">#{escape(content.heading)}</h1>
              #{paragraphs(content[:lines] || [])}
              #{code_block(content[:code])}
              #{button(content[:action])}
            </td></tr>
            <tr><td style="padding:20px 12px 0;text-align:center;font-family:#{@font};font-size:12px;line-height:18px;color:#{@muted};">
              #{escape(content[:footer] || "")}
            </td></tr>
          </table>
        </td></tr>
      </table>
    </body>
    </html>
    """
  end

  defp paragraphs(lines),
    do:
      Enum.map_join(
        lines,
        &~s(<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:#{@text};">#{escape(&1)}</p>)
      )

  defp code_block(nil), do: ""

  defp code_block(code),
    do: """
    <p style="margin:8px 0 24px;text-align:center;">
      <span style="display:inline-block;padding:14px 28px;border:1px solid #{@cyan};border-radius:10px;background:#{@navy};font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:0.35em;color:#{@cyan};">#{escape(code)}</span>
    </p>
    """

  defp button(nil), do: ""

  defp button({label, url}),
    do: """
    <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:12px auto 24px;">
      <tr><td style="border-radius:10px;background:#{@cyan};background-image:linear-gradient(90deg,#{@cyan},#{@purple});">
        <a href="#{escape(url)}" style="display:inline-block;padding:12px 28px;font-family:#{@font};font-size:15px;font-weight:600;color:#{@navy};text-decoration:none;">#{escape(label)}</a>
      </td></tr>
    </table>
    <p style="margin:0;font-size:12px;line-height:18px;color:#{@muted};word-break:break-all;">Or paste this link into your browser:<br><a href="#{escape(url)}" style="color:#{@cyan};">#{escape(url)}</a></p>
    """

  defp escape(text), do: text |> to_string() |> Plug.HTML.html_escape()
end
`,
    },
    "add_auth_email_template",
  );

/** Changing email, verified with a code while require_2fa is on */
const add_auth_email_change = async ({ AuthLibDir, AppNameCamel, ApiNameCamel }: ApiAppData) =>
  generateFile(
    {
      dir: join(AuthLibDir, "accounts"),
      filename: "email_change.ex",
      content: `defmodule ${ApiNameCamel}.Accounts.EmailChange do
  @moduledoc """
  Changing a signed-in user's email. Every account has one. While the server requires
  two-factor (\`require_2fa\`), a new email is only saved once the code sent to it comes
  back; otherwise it changes right away.

  ## Examples

      {:ok, _} = ${ApiNameCamel}.Accounts.EmailChange.request(user, "new@example.com")
      ${ApiNameCamel}.Accounts.EmailChange.confirm(user, "new@example.com", "123456")
  """
  import Ecto.Query, warn: false

  alias ${ApiNameCamel}.Accounts.{TwoFactor, User, UserNotifier, UserToken}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @context "change_email"
  @code_minutes 10

  @doc "Whether a new email must be verified with a code before it is saved."
  def verification_required?, do: TwoFactor.server_required?()

  @doc "Saves the new email, or emails a code to it first. Returns {:ok, user} or {:ok, :verify}."
  def request(%User{} = user, email) do
    changeset = User.email_changeset(user, %{email: email})

    cond do
      not changeset.valid? -> {:error, changeset}
      verification_required?() -> send_code(user, changeset.changes.email)
      true -> Repo.update(changeset)
    end
  end

  defp send_code(user, email) do
    code = TwoFactor.new_code()
    Repo.delete_all(UserToken.by_user_and_contexts_query(user, [@context]))

    Repo.insert!(%UserToken{
      token: TwoFactor.hash(code),
      context: @context,
      sent_to: email,
      user_id: user.id
    })

    UserNotifier.deliver_email_verification_code(email, code)
    {:ok, :verify}
  end

  @doc "Saves a new email once the code sent to it is entered. The email counts as confirmed."
  def confirm(%User{} = user, email, code) do
    from(t in UserToken,
      where:
        t.user_id == ^user.id and t.context == @context and t.sent_to == ^email and
          t.token == ^TwoFactor.hash(code) and t.inserted_at > ago(@code_minutes, "minute")
    )
    |> Repo.delete_all()
    |> case do
      {1, _} ->
        user
        |> User.email_changeset(%{email: email})
        |> Ecto.Changeset.put_change(:confirmed_at, DateTime.utc_now() |> DateTime.truncate(:second))
        |> Repo.update()

      _ ->
        {:error, :invalid_code}
    end
  end
end
`,
    },
    "add_auth_email_change",
  );

/** OAuth accounts: link many, sign up with a chosen email */
const add_auth_oauth_accounts = async ({ AuthLibDir, AppNameCamel, ApiNameCamel }: ApiAppData) =>
  generateFile(
    {
      dir: join(AuthLibDir, "accounts"),
      filename: "oauth_accounts.ex",
      content: `defmodule ${ApiNameCamel}.Accounts.OAuthAccounts do
  @moduledoc """
  OAuth accounts linked to users. A user can link any number of them, several from the
  same provider too; each provider account belongs to one user.

  Signing up with OAuth does not create the user straight away. The provider's details
  wait in an encrypted \`pending\` token while the person picks the account's email, which
  does not have to match the provider's. While \`require_2fa\` is on, that email is
  verified with a code first. The code is derived from the token and the email, so
  nothing is stored before the account exists.

  ## Examples

      ${ApiNameCamel}.Accounts.OAuthAccounts.list(user)
      ${ApiNameCamel}.Accounts.OAuthAccounts.user_for("github", "12345")

  OAuth sign-ups have no password until the user sets one.
  """
  import Ecto.Query, warn: false

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{OAuthToken, TwoFactor, User, UserNotifier}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @pending_salt "oauth_signup"
  @pending_seconds 900
  @link_salt "oauth_link"
  @link_seconds 300

  @doc "The provider accounts linked to the user, oldest first."
  def list(%User{id: id}),
    do: Repo.all(from(t in OAuthToken, where: t.user_id == ^id, order_by: t.inserted_at))

  @doc "The user a provider account is linked to, or nil."
  def user_for(provider, provider_user_id) do
    from(t in OAuthToken,
      where: t.provider == ^to_string(provider) and t.provider_user_id == ^to_string(provider_user_id),
      preload: :user
    )
    |> Repo.one()
    |> case do
      nil -> nil
      token -> token.user
    end
  end

  @doc "Links a provider account to the user, or refreshes its tokens when it is already theirs."
  def link(%User{id: user_id}, provider, profile, token_data) do
    attrs = attrs(provider, profile, token_data)

    case Repo.get_by(OAuthToken, provider: attrs.provider, provider_user_id: attrs.provider_user_id) do
      nil -> %OAuthToken{user_id: user_id} |> OAuthToken.changeset(attrs) |> Repo.insert()
      %OAuthToken{user_id: ^user_id} = token -> token |> OAuthToken.changeset(attrs) |> Repo.update()
      _theirs -> {:error, :linked_to_another_user}
    end
  end

  @doc "Unlinks one of the user provider accounts; {:error, :not_found} when it is not theirs."
  def unlink(%User{id: user_id}, id) do
    case Repo.get_by(OAuthToken, id: id, user_id: user_id) do
      nil -> {:error, :not_found}
      token -> Repo.delete(token)
    end
  end

  @doc "A short-lived token the account page passes to the OAuth popup to link instead of sign in."
  def link_token(%User{id: id}), do: Phoenix.Token.sign(${ApiNameCamel}.Endpoint, @link_salt, id)

  @doc "The user a link token from link_token/1 stands for: {:ok, user} or :error."
  def link_user(token) when is_binary(token) do
    with {:ok, id} <- Phoenix.Token.verify(${ApiNameCamel}.Endpoint, @link_salt, token, max_age: @link_seconds),
         %User{} = user <- Repo.get(User, id) do
      {:ok, user}
    else
      _ -> :error
    end
  end

  def link_user(_token), do: :error

  @doc "An encrypted token holding a provider sign-up until the user picks an email."
  def pending(provider, profile, token_data),
    do: Phoenix.Token.encrypt(${ApiNameCamel}.Endpoint, @pending_salt, attrs(provider, profile, token_data))

  @doc "Decrypts a pending sign-up token: {:ok, attrs} or {:error, :expired}."
  def pending_details(pending) do
    case Phoenix.Token.decrypt(${ApiNameCamel}.Endpoint, @pending_salt, pending, max_age: @pending_seconds) do
      {:ok, attrs} -> {:ok, attrs}
      _ -> {:error, :expired}
    end
  end

  @doc "Whether the email chosen for an OAuth sign-up must be verified with a code."
  def email_verification_required?, do: TwoFactor.server_required?()

  @doc "Emails the code that verifies the sign-up email."
  def send_signup_code(pending, email) do
    with {:ok, _attrs} <- pending_details(pending) do
      UserNotifier.deliver_email_verification_code(email, signup_code(pending, email))
      :ok
    end
  end

  @doc "Creates the user with the chosen email and links the provider account."
  def complete_signup(pending, email, code \\\\ nil) do
    with {:ok, attrs} <- pending_details(pending),
         :ok <- check_code(pending, email, code) do
      Ecto.Multi.new()
      |> Ecto.Multi.insert(:account, passwordless_signup_changeset(email))
      |> Accounts.claim_first_account()
      |> Accounts.create_personal_account()
      |> Ecto.Multi.insert(:oauth, &OAuthToken.changeset(%OAuthToken{user_id: &1.account.id}, attrs))
      |> Repo.transaction()
      |> case do
        {:ok, %{account: user}} -> {:ok, user}
        {:error, _step, %Ecto.Changeset{} = changeset, _changes} -> {:error, changeset}
        {:error, _step, reason, _changes} -> {:error, reason}
      end
    end
  end

  defp passwordless_signup_changeset(email) do
    changeset = User.email_changeset(%User{}, %{email: email})

    if email_verification_required?(),
      do: Ecto.Changeset.put_change(changeset, :confirmed_at, DateTime.utc_now() |> DateTime.truncate(:second)),
      else: changeset
  end

  defp check_code(pending, email, code) do
    cond do
      not email_verification_required?() -> :ok
      Plug.Crypto.secure_compare(to_string(code), signup_code(pending, email)) -> :ok
      true -> {:error, :invalid_code}
    end
  end

  defp signup_code(pending, email) do
    <<n::unsigned-32, _rest::binary>> =
      :crypto.mac(:hmac, :sha256, ${ApiNameCamel}.Endpoint.config(:secret_key_base), pending <> "|" <> String.downcase(email))

    n |> rem(1_000_000) |> Integer.to_string() |> String.pad_leading(6, "0")
  end

  @doc "The provider user id from a profile (id or sub), as a string."
  def provider_user_id(profile), do: to_string(profile["id"] || profile["sub"] || "")

  @doc "The profile email, or nil when missing or the undeliverable placeholder given by providers that never share an email."
  def provider_email(%{"email" => email}) when is_binary(email),
    do: if(String.ends_with?(email, ".oauth.invalid"), do: nil, else: email)

  def provider_email(_profile), do: nil

  defp attrs(provider, profile, token_data),
    do: %{
      provider: to_string(provider),
      provider_user_id: provider_user_id(profile),
      provider_email: provider_email(profile),
      access_token: token_data["access_token"],
      refresh_token: token_data["refresh_token"],
      expires_at: expires_at(token_data["expires_in"])
    }

  defp expires_at(nil), do: nil

  defp expires_at(seconds),
    do: DateTime.utc_now() |> DateTime.add(seconds, :second) |> DateTime.truncate(:second)
end
`,
    },
    "add_auth_oauth_accounts",
  );

/** Recovery codes in the configured batch size (config :app, recovery_code_count) */
const add_auth_recovery = async ({
  AuthLibDir,
  AppNameCamel: _AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(AuthLibDir, "accounts"),
      filename: "recovery.ex",
      content: `defmodule ${ApiNameCamel}.Accounts.Recovery do
  @moduledoc """
  Issues recovery codes in the configured batch size:
  \`config :${AppNameSnake}, recovery_code_count: 12\` (config/config.exs).

  ## Examples

      codes = ${ApiNameCamel}.Accounts.Recovery.issue(user)
      ${ApiNameCamel}.Accounts.Recovery.count()
  """
  alias Ithibati.Identity.RecoveryCodes

  @doc "How many recovery codes a batch holds (config :recovery_code_count, default 12)."
  def count, do: Application.get_env(:${AppNameSnake}, :recovery_code_count, 12)

  @doc "A fresh batch for the user; earlier codes stop working."
  def issue(user), do: RecoveryCodes.regenerate(user, count: count())
end
`,
    },
    "add_auth_recovery",
  );

const add_auth_user_notifier = async ({
  AuthLibDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "user_notifier.ex",
    _displayName = ApiNameCamel.replace(/Web$/, ""),
    content = `defmodule ${ApiNameCamel}.Accounts.UserNotifier do
  @moduledoc """
  Every email the auth app sends, as themed HTML with a plain-text part.

  ## Examples

      ${ApiNameCamel}.Accounts.UserNotifier.deliver_confirmation_instructions(user, url)
      ${ApiNameCamel}.Accounts.UserNotifier.deliver_two_factor_code(user, "123456")

  The sender comes from external_service_keys/email.exs (from_name, from_address), via runtime.exs.
  """
  import Swoosh.Email

  alias ${ApiNameCamel}.Accounts.{ChangeText, EmailTemplate}

  alias ${AppNameCamel}.Mailer

  defp sender,
    do: Application.get_env(:${AppNameSnake}, :email, [])[:from] || {"${AppNameCamel}", "contact@example.com"}

  defp deliver(recipient, subject, content) do
    {app, _address} = from = sender()

    email =
      new()
      |> to(recipient)
      |> from(from)
      |> subject(subject)
      |> text_body(EmailTemplate.text(app, content))
      |> html_body(EmailTemplate.html(app, content))

    with {:ok, _metadata} <- Mailer.deliver(email), do: {:ok, email}
  end

  @doc "Deliver instructions to confirm account."
  def deliver_confirmation_instructions(user, url),
    do:
      deliver(user.email, "Confirm your account", %{
        heading: "Confirm your account",
        lines: ["Welcome! Confirm #{user.email} to finish setting up your account."],
        action: {"Confirm account", url},
        footer: "If you didn't create an account, you can ignore this email."
      })

  @doc "Deliver instructions to reset a user password."
  def deliver_reset_password_instructions(user, url),
    do:
      deliver(user.email, "Reset your password", %{
        heading: "Reset your password",
        lines: ["We got a request to reset the password for #{user.email}."],
        action: {"Choose a new password", url},
        footer: "If you didn't ask for this, you can ignore this email. Your password stays the same."
      })

  @doc "Deliver a two-factor sign-in code."
  def deliver_two_factor_code(user, code),
    do:
      deliver(user.email, "Your sign-in code", %{
        heading: "Your sign-in code",
        lines: ["Enter this code to finish signing in. It expires in 10 minutes."],
        code: code,
        footer: "If you didn't try to sign in, change your password now."
      })

  @doc "Deliver instructions to update a user email."
  def deliver_update_email_instructions(user, url),
    do:
      deliver(user.email, "Confirm your new email", %{
        heading: "Confirm your new email",
        lines: ["Confirm this address to make it the email on your account."],
        action: {"Confirm new email", url},
        footer: "If you didn't ask for this change, you can ignore this email."
      })

  @doc "Deliver a code that verifies an email address before it is used."
  def deliver_email_verification_code(email, code),
    do:
      deliver(email, "Verify your email", %{
        heading: "Verify your email",
        lines: ["Enter this code to confirm this address for your account. It expires in 10 minutes."],
        code: code,
        footer: "If you didn't ask for this, you can ignore this email."
      })

  @doc "Deliver an invitation to register, and to join the account when one is named."
  def deliver_invitation(email, url, inviter_email, note, account_name \\\\ nil),
    do:
      deliver(email, "You're invited", %{
        heading: "You're invited",
        lines:
          ["#{inviter_email} invited you to #{invited_to(account_name)}."] ++
            if(note in [nil, ""], do: [], else: ["\\"#{note}\\""]),
        action: {"Create your account", url},
        footer: "If you weren't expecting this, you can ignore this email."
      })

  @doc """
  Tell someone what an admin changed for them, and why. Every such change uses this one email. Takes
  the \`:url\` of the app, and \`:appeal?\` when they can appeal there.
  """
  def deliver_account_change(%{email: email, user_id: user_id}, log, opts),
    do:
      deliver(email, "Your account was changed", %{
        heading: "Your account was changed",
        lines:
          [ChangeText.sentence(log, user_id), "Changed by: #{ChangeText.made_by(log)}"] ++
            if(log.reason, do: ["Reason: #{log.reason}"], else: []) ++
            if(opts[:appeal?],
              do: ["If you think this is wrong, sign in to see it and appeal."],
              else: []
            ),
        action: {if(opts[:appeal?], do: "See and appeal", else: "Open the app"), opts[:url]},
        footer: "You get this email because someone else changed something about your account."
      })

  defp invited_to(nil), do: "create an account"
  defp invited_to(account_name), do: "join #{account_name}"
end
`;

  return generateFile({ dir, filename, content }, "add_auth_user_notifier");
};

const add_auth_oauth_state = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "oauth_state.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.OAuthState do
  @moduledoc """
  Ecto schema for a pending OAuth sign-in: the state value sent to the provider, checked on its
  callback and removed once expired.

  ## Examples

      %${ApiNameCamel}.Accounts.OAuthState{}
      |> ${ApiNameCamel}.Accounts.OAuthState.changeset(%{state: state, provider: "github"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          state: String.t() | nil,
          provider: String.t() | nil,
          expires_at: DateTime.t() | nil,
          inserted_at: DateTime.t() | nil
        }

  schema "oauth_states" do
    field(:state, :string)
    field(:provider, :string)
    field(:expires_at, :utc_datetime)

    timestamps(type: :utc_datetime, updated_at: false)
  end

  @doc false
  def changeset(oauth_state, attrs) do
    oauth_state
    |> cast(attrs, [:state, :provider, :expires_at])
    |> validate_required([:state, :provider, :expires_at])
    |> validate_length(:provider, max: 50)
    |> unique_constraint(:state)
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_oauth_state");
};

const add_auth_oauth_token = async ({ AuthLibDir, ApiNameCamel, AppNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "oauth_token.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.OAuthToken do
  @moduledoc """
  Ecto schema for a provider's tokens on a linked OAuth account.

  ## Examples

      %${ApiNameCamel}.Accounts.OAuthToken{}
      |> ${ApiNameCamel}.Accounts.OAuthToken.changeset(%{access_token: token, provider: "github"})

  The access and refresh tokens are stored encrypted (${AppNameCamel}.AuthRepo.Encrypted).
  One provider account belongs to one user; a user may link many, even from one provider.
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.User

  @primary_key {:id, :binary_id, autogenerate: false, read_after_writes: true}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          user_id: Ecto.UUID.t() | nil,
          provider: String.t() | nil,
          access_token: String.t() | nil,
          refresh_token: String.t() | nil,
          expires_at: DateTime.t() | nil,
          provider_user_id: String.t() | nil,
          provider_email: String.t() | nil,
          user: User.t() | Ecto.Association.NotLoaded.t() | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  schema "oauth_tokens" do
    field(:provider, :string)
    field(:access_token, ${AppNameCamel}.AuthRepo.Encrypted, redact: true)
    field(:refresh_token, ${AppNameCamel}.AuthRepo.Encrypted, redact: true)
    field(:expires_at, :utc_datetime)
    field(:provider_user_id, :string)
    field(:provider_email, :string)
    belongs_to(:user, User)

    timestamps(type: :utc_datetime)
  end

  @doc false
  def changeset(oauth_token, attrs) do
    oauth_token
    |> cast(attrs, [
      :provider,
      :access_token,
      :refresh_token,
      :expires_at,
      :provider_user_id,
      :provider_email,
      :user_id
    ])
    |> validate_required([:provider, :provider_user_id, :access_token, :user_id])
    |> validate_length(:provider, max: 50)
    |> unique_constraint([:provider, :provider_user_id])
  end
end
`;

  return generateFile({ dir, filename, content }, "add_auth_oauth_token");
};

const add_auth_account_schema = async ({ AuthLibDir, ApiNameCamel, AppNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "account.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.Account do
  @moduledoc """
  Ecto schema for an account: the space users belong to, with an optional master account
  above it, and the query for an account's hierarchy.

  ## Examples

      %${ApiNameCamel}.Accounts.Account{}
      |> ${ApiNameCamel}.Accounts.Account.changeset(%{name: "Acme"})
      ${ApiNameCamel}.Accounts.Account.build_account_hierarchy_query(user.id)

  require_2fa covers this account and every account below it; see Accounts.TwoFactor.
  """
  use Ecto.Schema
  import Ecto.Changeset
  import Ecto.Query

  alias ${ApiNameCamel}.Accounts.{Account, AccountAccess, User}

  alias ${AppNameCamel}.AuthRepo, as: AuthRepo

  @primary_key {:id, :binary_id, autogenerate: false, read_after_writes: true}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          name: String.t() | nil,
          parent_account_id: Ecto.UUID.t() | nil,
          owner_id: Ecto.UUID.t() | nil,
          require_2fa: boolean(),
          disabled_at: DateTime.t() | nil,
          parent_account: Account.t() | nil,
          owner: %User{} | nil,
          master_account: Account.t() | nil,
          access_entries: [AccountAccess.t()] | nil,
          parent_accounts: [Account.t()] | nil,
          access_tags: [map()] | nil
        }

  schema "accounts" do
    field(:name, :string)
    belongs_to(:parent_account, Account, foreign_key: :parent_account_id)
    belongs_to(:owner, User, foreign_key: :owner_id)
    field(:require_2fa, :boolean, default: false)
    field(:allow_email_codes, :boolean, default: true)
    field(:disabled_at, :utc_datetime)
    field(:master_account, :any, virtual: true, default: nil)
    field(:parent_accounts, {:array, :map}, virtual: true, default: [])
    field(:access_tags, {:array, :map}, virtual: true, default: [])
    has_many(:access_entries, AccountAccess, foreign_key: :account_id)

    timestamps(type: :utc_datetime)
  end

  @doc false
  def changeset(account, attrs) do
    account
    |> cast(attrs, [:name, :parent_account_id, :owner_id, :require_2fa, :allow_email_codes])
    |> validate_required([:name, :owner_id])
    |> validate_length(:name, min: 1, max: 120)
    |> validate_parent()
    |> assoc_constraint(:parent_account)
    |> assoc_constraint(:owner)
  end

  defp validate_parent(changeset) do
    id = get_field(changeset, :id)

    if id && get_field(changeset, :parent_account_id) == id,
      do: add_error(changeset, :parent_account_id, "cannot be its own parent"),
      else: changeset
  end

  @doc "Ids of every account beneath the given one."
  def descendant_ids(account_id, max_depth) do
    account_id
    |> descendants_query(max_depth)
    |> select([a, _t], a.id)
    |> AuthRepo.all()
  end

  @doc "How many levels of accounts are beneath the given one."
  def subtree_height(account_id, max_depth) do
    account_id
    |> descendants_query(max_depth)
    |> select([_a, t], max(t.depth))
    |> AuthRepo.one()
    |> Kernel.||(0)
  end

  @doc "Ids of every disabled account and every account beneath one."
  def disabled_ids(max_depth) do
    from(a in Account, where: not is_nil(a.disabled_at), select: %{id: a.id, depth: 0})
    |> tree_query(max_depth)
    |> select([a, _t], a.id)
    |> distinct(true)
    |> AuthRepo.all()
  end

  defp descendants_query(account_id, max_depth),
    do:
      from(a in Account,
        where: a.parent_account_id == ^account_id,
        select: %{id: a.id, depth: 1}
      )
      |> tree_query(max_depth)

  defp tree_query(base, max_depth) do
    step =
      from(a in Account,
        join: t in "account_tree",
        on: a.parent_account_id == t.id,
        where: t.depth < ^max_depth,
        select: %{id: a.id, depth: t.depth + 1}
      )

    Account
    |> recursive_ctes(true)
    |> with_cte("account_tree", as: ^union_all(base, ^step))
    |> join(:inner, [a], t in "account_tree", on: t.id == a.id)
  end

  @doc "Ids of every account above the given one, nearest first."
  def ancestor_ids(account_id, max_depth) do
    base =
      from(a in Account,
        join: c in Account,
        on: c.parent_account_id == a.id,
        where: c.id == ^account_id,
        select: %{id: a.id, parent_account_id: a.parent_account_id, depth: 1}
      )

    step =
      from(a in Account,
        join: t in "account_tree",
        on: t.parent_account_id == a.id,
        where: t.depth < ^max_depth,
        select: %{id: a.id, parent_account_id: a.parent_account_id, depth: t.depth + 1}
      )

    Account
    |> recursive_ctes(true)
    |> with_cte("account_tree", as: ^union_all(base, ^step))
    |> join(:inner, [a], t in "account_tree", on: t.id == a.id)
    |> order_by([_a, t], asc: t.depth)
    |> select([a, _t], a.id)
    |> AuthRepo.all()
  end

  @doc """
  Populates the \`master_account\` virtual field by recursively walking
  the account's parents until the root account is found.
  """
  @spec put_master_account(t()) :: t()
  def put_master_account(%Account{id: nil} = account), do: %{account | master_account: nil}

  def put_master_account(%Account{id: id} = account) do
    master =
      Account
      |> build_master_account_cte(id)
      |> AuthRepo.one()

    %{account | master_account: master}
  end

  defp build_master_account_cte(queryable, id) do
    base_query =
      from a in queryable,
        where: a.id == ^id,
        select: %{id: a.id, parent_account_id: a.parent_account_id}

    recursive_query =
      from a in queryable,
        join: ancestor in "account_ancestors",
        on: ancestor.parent_account_id == a.id,
        select: %{id: a.id, parent_account_id: a.parent_account_id}

    cte =
      base_query
      |> union_all(^recursive_query)

    queryable
    |> recursive_ctes(true)
    |> with_cte("account_ancestors", as: ^cte)
    |> join(:inner, [account], ancestor in "account_ancestors", on: ancestor.id == account.id)
    |> where([account, ancestor], is_nil(ancestor.parent_account_id))
    |> select([account, _ancestor], account)
    |> limit(1)
  end

  @doc """
  Builds a recursive query that returns all accounts owned by the given user along with their ancestor chain.
  Each row contains the account struct, the descendant account id (an account owned by the user), and the depth
  of the ancestor relative to that descendant (0 for the descendant itself, increasing by 1 per level).
  """
  @spec build_account_hierarchy_query(Ecto.Queryable.t(), Ecto.UUID.t()) :: Ecto.Query.t()
  def build_account_hierarchy_query(queryable \\\\ Account, user_id) do
    base_query =
      from a in queryable,
        where: a.owner_id == ^user_id,
        select: %{
          descendant_id: a.id,
          account_id: a.id,
          parent_account_id: a.parent_account_id,
          depth: 0
        }

    recursive_query =
      from a in queryable,
        join: path in "account_hierarchy",
        on: path.parent_account_id == a.id,
        select: %{
          descendant_id: path.descendant_id,
          account_id: a.id,
          parent_account_id: a.parent_account_id,
          depth: path.depth + 1
        }

    cte =
      base_query
      |> union_all(^recursive_query)

    queryable
    |> recursive_ctes(true)
    |> with_cte("account_hierarchy", as: ^cte)
    |> join(:inner, [account], path in "account_hierarchy", on: path.account_id == account.id)
    |> select([account, path], %{
      account: account,
      descendant_id: path.descendant_id,
      depth: path.depth
    })
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_account_schema");
};

const add_auth_access_group = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "access_group.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.AccessGroup do
  @moduledoc """
  Ecto schema for an access group: a named set of access tags given to users together. Its tags
  all have its scope. One with an account_id is that account's own, with a generated name and a
  label for people to read (${ApiNameCamel}.Accounts.AccountGroups).

  ## Examples

      %${ApiNameCamel}.Accounts.AccessGroup{}
      |> ${ApiNameCamel}.Accounts.AccessGroup.changeset(%{name: "admins"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AccessTag, Account}

  @type t :: %__MODULE__{
          name: String.t() | nil,
          desc: String.t() | nil,
          scope: :app | :account,
          label: String.t() | nil,
          account_id: Ecto.UUID.t() | nil,
          account: Account.t() | nil,
          tags: [AccessTag.t()] | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:name, :string, autogenerate: false}
  schema "access_groups" do
    field(:desc, :string)
    field(:scope, Ecto.Enum, values: [:app, :account], default: :app)
    field(:label, :string)
    belongs_to(:account, Account, type: :binary_id)

    many_to_many :tags, AccessTag,
      join_through: "group_tags",
      join_keys: [group_id: :name, tag_id: :name],
      on_replace: :delete

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates access group fields."
  def changeset(group, attrs) do
    group
    |> cast(attrs, [:name, :desc, :scope])
    |> validate_required([:name])
  end

  @doc "Casts the name people see on an account's own group."
  def label_changeset(group, attrs) do
    group
    |> cast(attrs, [:label])
    |> validate_required([:label])
    |> validate_length(:label, max: 120)
  end
end
`;

  return generateFile({ dir, filename, content }, "add_auth_access_group");
};

const add_auth_access_tag = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "access_tag.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.AccessTag do
  @moduledoc """
  Ecto schema for an access tag: one permission that routes can require. An app tag is given to
  users everywhere; an account tag only within an account (${ApiNameCamel}.Accounts.AccountAccess).

  ## Examples

      %${ApiNameCamel}.Accounts.AccessTag{}
      |> ${ApiNameCamel}.Accounts.AccessTag.changeset(%{name: "billing"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.AccessGroup

  @type t :: %__MODULE__{
          name: String.t() | nil,
          desc: String.t() | nil,
          scope: :app | :account,
          groups: [AccessGroup.t()] | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:name, :string, autogenerate: false}
  schema "access_tags" do
    field(:desc, :string)
    field(:scope, Ecto.Enum, values: [:app, :account], default: :app)

    many_to_many :groups, AccessGroup,
      join_through: "group_tags",
      join_keys: [tag_id: :name, group_id: :name],
      on_replace: :delete

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates access tag fields."
  def changeset(tag, attrs) do
    tag
    |> cast(attrs, [:name, :desc, :scope])
    |> validate_required([:name])
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_access_tag");
};

const add_auth_account_access = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "account_access.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.AccountAccess do
  @moduledoc """
  Ecto schema for an access tag or group an account offers, and how far it reaches.

  It gives nobody access by itself: \`${ApiNameCamel}.Accounts.UserAccountAccess\` links the users who
  hold it.

    * \`applies_to: :account\` - that account only
    * \`applies_to: :subaccounts\` - that account and every account beneath it
    * \`members: false\` - data the account owns
    * \`members: true\` - also data owned by the people who directly belong to it

  The database refuses a tag or group whose scope is app. SQLite names a broken unique index by
  its columns and Postgres by its name, so the changesets know both.

  ## Examples

      %${ApiNameCamel}.Accounts.AccountAccess{}
      |> ${ApiNameCamel}.Accounts.AccountAccess.changeset(%{account_id: account.id, tag_id: "reports", applies_to: :subaccounts})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AccessGroup, AccessTag, Account, UserAccountAccess}

  @foreign_key_type :binary_id
  @reach_indexes [
    :account_access_tags_and_groups_tag_index,
    :account_access_tags_and_groups_group_index,
    :account_access_tags_and_groups_account_id_tag_id_applies_to_members_index,
    :account_access_tags_and_groups_account_id_group_id_applies_to_members_index
  ]

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          account_id: Ecto.UUID.t() | nil,
          tag_id: String.t() | nil,
          group_id: String.t() | nil,
          applies_to: :account | :subaccounts,
          members: boolean(),
          account: Account.t() | nil,
          tag: AccessTag.t() | nil,
          group: AccessGroup.t() | nil,
          holders: [UserAccountAccess.t()] | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "account_access_tags_and_groups" do
    belongs_to(:account, Account)
    belongs_to(:tag, AccessTag, foreign_key: :tag_id, references: :name, type: :string)
    belongs_to(:group, AccessGroup, foreign_key: :group_id, references: :name, type: :string)
    field(:applies_to, Ecto.Enum, values: [:account, :subaccounts], default: :account)
    field(:members, :boolean, default: false)
    has_many(:holders, UserAccountAccess)

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates the account's tag or group."
  def changeset(access, attrs) do
    access
    |> cast(attrs, [:account_id, :tag_id, :group_id])
    |> validate_required([:account_id])
    |> reach_changeset(attrs)
  end

  @doc "Casts a change of reach, leaving the tag or group as it is."
  def reach_changeset(access, attrs) do
    access
    |> cast(attrs, [:applies_to, :members])
    |> validate_required([:applies_to, :members])
    |> then(&Enum.reduce(@reach_indexes, &1, fn name, changeset ->
      unique_constraint(changeset, :applies_to, name: name)
    end))
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_account_access");
};

const add_auth_user_access = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "user_access.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.UserAccess do
  @moduledoc """
  Ecto schema giving a user an app tag or group everywhere, for good or until expires_at.
  Accounts.grant_access/3 makes them. Account tags go through ${ApiNameCamel}.Accounts.Offers instead,
  and the database refuses them here.

  ## Examples

      %${ApiNameCamel}.Accounts.UserAccess{}
      |> ${ApiNameCamel}.Accounts.UserAccess.changeset(%{user_id: user.id, tag_id: "reports"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AccessGroup, AccessTag, User}

  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          user_id: Ecto.UUID.t() | nil,
          tag_id: String.t() | nil,
          group_id: String.t() | nil,
          user: User.t() | nil,
          tag: AccessTag.t() | nil,
          group: AccessGroup.t() | nil,
          granted_by: Ecto.UUID.t() | nil,
          granter: User.t() | nil,
          reason: String.t() | nil,
          expires_at: DateTime.t() | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "user_access" do
    belongs_to :user, User

    belongs_to :tag, AccessTag,
      foreign_key: :tag_id,
      references: :name,
      type: :string

    belongs_to :group, AccessGroup,
      foreign_key: :group_id,
      references: :name,
      type: :string

    belongs_to(:granter, User, foreign_key: :granted_by)
    field(:reason, :string)
    field(:expires_at, :utc_datetime)

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates a user access entry."
  def changeset(user_access, attrs) do
    user_access
    |> cast(attrs, [:user_id, :tag_id, :group_id, :granted_by, :reason, :expires_at])
    |> validate_required([:user_id, :tag_id])
    |> validate_length(:reason, max: 500)
    |> unique_constraint(:tag_id, name: :user_access_direct_index)
    |> unique_constraint(:tag_id, name: :user_access_group_index)
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_access");
};

const add_auth_group_tag = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    filename = "group_tag.ex",
    content = `defmodule ${ApiNameCamel}.Accounts.GroupTag do
  @moduledoc """
  Ecto schema joining an access group to the access tags it grants. The database refuses a link
  whose scope differs from the group's or the tag's.

  ## Examples

      %${ApiNameCamel}.Accounts.GroupTag{}
      |> ${ApiNameCamel}.Accounts.GroupTag.changeset(%{access_group_id: group.id, access_tag_id: tag.id})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AccessGroup, AccessTag}

  @type t :: %__MODULE__{
          group_id: String.t() | nil,
          tag_id: String.t() | nil,
          scope: :app | :account,
          group: AccessGroup.t() | nil,
          tag: AccessTag.t() | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key false
  schema "group_tags" do
    belongs_to :group, AccessGroup,
      foreign_key: :group_id,
      references: :name,
      type: :string,
      primary_key: true

    belongs_to :tag, AccessTag,
      foreign_key: :tag_id,
      references: :name,
      type: :string,
      primary_key: true

    field(:scope, Ecto.Enum, values: [:app, :account], default: :app)

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates a group-tag link."
  def changeset(group_tag, attrs) do
    group_tag
    |> cast(attrs, [:group_id, :tag_id, :scope])
    |> validate_required([:group_id, :tag_id])
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_group_tag");
};

export {
  add_auth_accounts_context,
  add_auth_user_schema,
  add_auth_user_token,
  add_auth_user_notifier,
  add_auth_email_template,
  add_auth_email_change,
  add_auth_recovery,
  add_auth_oauth_accounts,
  add_auth_oauth_state,
  add_auth_oauth_token,
  add_auth_account_schema,
  add_auth_access_group,
  add_auth_access_tag,
  add_auth_account_access,
  add_auth_user_access,
  add_auth_group_tag,
};
