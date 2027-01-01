/**
 * Writes the account membership modules: the member and access group schemas, the accounts API controller and the plug that sets the account from the access token's claim.
 *
 * @module generators/add_auth/add_auth_account_members
 * @example
 * ```ts
 * import { add_auth_account_member } from "@/generators/add_auth/add_auth_account_members";
 * await add_auth_account_member(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

/** Schema: a user's role in an account and in every account beneath it */
const add_auth_account_member = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(
      AppDir,
      `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/accounts`,
    ),
    content = `defmodule ${ApiNameCamel}.Accounts.AccountMember do
  @moduledoc """
  Ecto schema for a user's membership of an account, with the role held there and in every
  account beneath it: owner or member. Managing an account takes its account_admin tag.

  ## Examples

      %${ApiNameCamel}.Accounts.AccountMember{}
      |> ${ApiNameCamel}.Accounts.AccountMember.changeset(%{account_id: account.id, user_id: user.id, role: "member"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{Account, User}

  @roles ~w(owner member)

  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          account_id: Ecto.UUID.t() | nil,
          user_id: Ecto.UUID.t() | nil,
          role: String.t(),
          account: Account.t() | nil,
          user: User.t() | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "account_members" do
    belongs_to(:account, Account)
    belongs_to(:user, User)
    field(:role, :string, default: "member")

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates a membership."
  def changeset(member, attrs) do
    member
    |> cast(attrs, [:account_id, :user_id, :role])
    |> validate_required([:account_id, :user_id, :role])
    |> validate_inclusion(:role, @roles)
    |> unique_constraint([:account_id, :user_id])
  end
end
`;

  return generateFile({ dir, filename: "account_member.ex", content }, "add_auth_account_member");
};

/** The /api/accounts endpoints */
const add_auth_account_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(
      AppDir,
      `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
    ),
    content = `defmodule ${ApiNameCamel}.AccountJSONController do
  @moduledoc """
  Accounts and their members. An account the user is not a member of answers 404, so ids
  cannot be probed; a member who may not do it gets 403. Changes need the account_admin tag,
  and deleting or transferring an account needs its owner.

  ## Examples

      get("/accounts", AccountJSONController, :index)
      post("/accounts", AccountJSONController, :create)
      put("/accounts/:id/parent", AccountJSONController, :move)
      post("/accounts/:id/members", AccountJSONController, :add_member)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  add_member only adds existing users, as plain members: ownership is transferred, and
  ${ApiNameCamel}.AccountAccessController gives account_admin.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  import ${ApiNameCamel}.AccountErrors, only: [fail: 2]

  alias ${ApiNameCamel}.{Accounts, AdminChange, ApiSchemas}
  alias ${ApiNameCamel}.Accounts.{Offers, User}

  action_fallback(${ApiNameCamel}.FallbackController)

  @doc false
  def __openapi__ do
    account = %{200 => ApiSchemas.data(ApiSchemas.account())}

    %{
      index: %{
        responses: %{200 => ApiSchemas.data(%{type: "array", items: ApiSchemas.account()})}
      },
      create: %{
        request: ApiSchemas.body(~w(name), %{name: name(), parent_account_id: uuid_or_null()}),
        responses: %{201 => ApiSchemas.data(ApiSchemas.account())}
      },
      update: %{request: AdminChange.body(~w(name), %{name: name()}), responses: account},
      move: %{
        request: AdminChange.body(~w(parent_account_id), %{parent_account_id: uuid_or_null()}),
        responses: account
      },
      transfer: %{request: AdminChange.body(~w(user_id), %{user_id: ApiSchemas.uuid()}), responses: account},
      members: %{
        responses: %{200 => ApiSchemas.data(%{type: "array", items: ApiSchemas.account_member()})}
      },
      add_member: %{
        request:
          AdminChange.body(~w(email), %{email: %{type: "string", format: "email"}}),
        responses: %{201 => ApiSchemas.data(ApiSchemas.account_member())}
      },
      delete: %{
        request: AdminChange.body(),
        responses: %{204 => %{description: "The account is deleted"}}
      },
      remove_member: %{
        request: AdminChange.body(),
        responses: %{204 => %{description: "The member is removed"}}
      }
    }
  end

  defp name, do: %{type: "string", minLength: 1, maxLength: 120}
  defp uuid_or_null, do: %{type: ["string", "null"], format: "uuid"}

  @doc "GET /api/accounts: every account the user can act in."
  @auth :user
  def index(conn, _params),
    do: json(conn, ${ApiNameCamel}.ResponseBodies.data(Accounts.list_accounts(conn.assigns.current_user)))

  @doc "POST /api/accounts: creates an account, beneath parent_account_id when given."
  @auth :user
  def create(%{assigns: %{current_user: user}} = conn, params) do
    case Accounts.create_account(user, params) do
      {:ok, account} -> conn |> put_status(:created) |> show(account)
      error -> fail(conn, error)
    end
  end

  @doc "PUT /api/accounts/:id: renames the account."
  @auth role: :admin, owner: [account: {:param, "id"}]
  def update(conn, %{"id" => id} = params) do
    with {:ok, account} <- authorize(conn, id, :admin),
         {:ok, account} <- Accounts.rename_account(account, params["name"], AdminChange.by(conn)) do
      show(conn, account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "DELETE /api/accounts/:id: deletes an account with no sub-accounts."
  @auth role: :owner, owner: [account: {:param, "id"}]
  def delete(%{assigns: %{current_user: user}} = conn, %{"id" => id}) do
    with {:ok, account} <- authorize(conn, id, :owner),
         false <- Accounts.last_account?(user, account) && {:error, :last_account},
         {:ok, _account} <- Accounts.delete_account(account, AdminChange.by(conn)) do
      send_resp(conn, :no_content, "")
    else
      error -> fail(conn, error)
    end
  end

  @doc "PUT /api/accounts/:id/parent: moves the account; null makes it top-level."
  @auth role: :admin, owner: [account: {:param, "id"}]
  def move(conn, %{"id" => id, "parent_account_id" => parent_id}) do
    with {:ok, account} <- authorize(conn, id, :admin),
         {:ok, parent_id} <- authorize_parent(conn, parent_id),
         {:ok, account} <- Accounts.move_account(account, parent_id, AdminChange.by(conn)) do
      show(conn, account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "PUT /api/accounts/:id/owner: makes a member the owner."
  @auth role: :owner, owner: [account: {:param, "id"}]
  def transfer(conn, %{"id" => id, "user_id" => user_id}) do
    with {:ok, account} <- authorize(conn, id, :owner),
         %User{} = new_owner <- Accounts.find_user(user_id) || {:error, :not_a_member},
         {:ok, account} <- Accounts.transfer_account_ownership(account, new_owner, AdminChange.by(conn)) do
      show(conn, account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "GET /api/accounts/:id/members: direct members, then inherited ones."
  @auth role: :member, owner: [account: {:param, "id"}]
  def members(conn, %{"id" => id}) do
    case Accounts.get_account(conn.assigns.current_user, id) do
      nil -> fail(conn, {:error, :not_found})
      account -> json(conn, ${ApiNameCamel}.ResponseBodies.data(Accounts.list_members(account)))
    end
  end

  @doc "POST /api/accounts/:id/members: adds an existing user."
  @auth role: :admin, owner: [account: {:param, "id"}]
  def add_member(conn, %{"id" => id} = params) do
    with {:ok, account} <- authorize(conn, id, :admin),
         %User{} = user <- get_user_by_email(params["email"]) || {:error, :user_not_found},
         {:ok, member} <- Accounts.add_account_member(account, user, AdminChange.by(conn)) do
      conn |> put_status(:created) |> json(${ApiNameCamel}.ResponseBodies.data(Accounts.new_member_entry(member, user)))
    else
      error -> fail(conn, error)
    end
  end

  @doc "DELETE /api/accounts/:id/members/:user_id: removes a direct member."
  @auth role: :admin, owner: [account: {:param, "id"}]
  def remove_member(conn, %{"id" => id, "user_id" => user_id}) do
    with {:ok, account} <- authorize(conn, id, :admin),
         %User{} = user <- Accounts.find_user(user_id) || {:error, :inherited},
         {:ok, _count} <- Accounts.remove_account_member(account, user, AdminChange.by(conn)) do
      send_resp(conn, :no_content, "")
    else
      error -> fail(conn, error)
    end
  end

  defp authorize(%{assigns: %{current_user: user}}, id, needed) do
    case Accounts.get_account(user, id) do
      nil -> {:error, :not_found}
      account -> permit(account, allowed?(needed, user, account))
    end
  end

  defp allowed?(:admin, user, account), do: Offers.admin?(user, account.id)
  defp allowed?(:owner, user, account), do: Accounts.effective_role(user, account.id) == "owner"

  defp permit(account, true), do: {:ok, account}
  defp permit(_account, false), do: {:error, :forbidden}

  defp authorize_parent(_conn, nil), do: {:ok, nil}

  defp authorize_parent(%{assigns: %{current_user: user}}, parent_id) do
    case Offers.admin?(user, parent_id) do
      true -> Ecto.UUID.cast(parent_id)
      false -> {:error, :forbidden}
    end
  end

  defp get_user_by_email(email) when is_binary(email), do: Accounts.get_user_by_email(email)
  defp get_user_by_email(_email), do: nil

  defp show(conn, account),
    do: json(conn, ${ApiNameCamel}.ResponseBodies.data(Accounts.describe_account(conn.assigns.current_user, account)))
end
`;

  return generateFile(
    { dir, filename: "account_json_controller.ex", content },
    "add_auth_account_json_controller",
  );
};

/** Limits a request to the account signed into its access token */
const add_auth_current_account_plug = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(
      AppDir,
      `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/plugs`,
    ),
    content = `defmodule ${ApiNameCamel}.Plugs.CurrentAccount do
  @moduledoc """
  Sets the account the request acts in, from the account claim signed into its access token.

  Request headers never name the account: a client picks one by refreshing its token at
  POST /api/users/token with account_id (and scope "subtree" to include sub-accounts in reads),
  which signs it in only for a member. Without the claim the request continues with no account;
  tenant entities then answer 400. A subtree scope widens GETs only; writes act in the account.

  Run it after \`${ApiNameCamel}.Plugs.ApiAuth\`, which assigns the claim. The repo is one that limits its queries to an account,
  as \`immutable -gen\` sets up for an entity with \`tenant: true\`. A server process can serve
  several requests, so every request starts with no account.

  ## Examples

      plug(${ApiNameCamel}.Plugs.CurrentAccount, repo: MyApp.Repo)
  """
  @behaviour Plug

  import ${ApiNameCamel}.Plugs.Deny, only: [deny: 3]
  import Plug.Conn

  alias ${ApiNameCamel}.Accounts

  @impl Plug
  def init(opts), do: Keyword.fetch!(opts, :repo)

  @impl Plug
  def call(conn, repo) do
    repo.put_account_id(nil)

    case conn.assigns[:token_account] do
      {id, scope} -> select(conn, repo, id, scope(scope, conn.method))
      _none -> conn
    end
  end

  defp select(%{assigns: %{current_user: %{} = user}} = conn, repo, id, scope) do
    if Accounts.account_member?(id, user),
      do: put_account(conn, repo, id, scope),
      else: deny(conn, :forbidden, "Forbidden")
  end

  defp select(conn, _repo, _id, _scope), do: deny(conn, :unauthorized, "Not authenticated")

  defp put_account(conn, repo, id, :self) do
    repo.put_account_id(id)
    assign(conn, :current_account_id, id)
  end

  defp put_account(conn, repo, id, :subtree) do
    repo.put_account_id(id, include: id |> Accounts.descendant_ids() |> Accounts.active_ids())
    assign(conn, :current_account_id, id)
  end

  defp scope("subtree", "GET"), do: :subtree
  defp scope(_scope, _method), do: :self
end
`;

  return generateFile(
    { dir, filename: "current_account.ex", content },
    "add_auth_current_account_plug",
  );
};

export { add_auth_account_member, add_auth_account_json_controller, add_auth_current_account_plug };
