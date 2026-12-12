/**
 * Writes the account membership modules: the member and access group schemas, the accounts API controller and the plug that reads the x-account-id header.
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
  account beneath it: owner, admin or member.

  ## Examples

      %${ApiNameCamel}.Accounts.AccountMember{}
      |> ${ApiNameCamel}.Accounts.AccountMember.changeset(%{account_id: account.id, user_id: user.id, role: "admin"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{Account, User}

  @roles ~w(owner admin member)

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

/** Schema: an access group every member of an account holds */
const add_auth_account_access_group = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(
      AppDir,
      `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/accounts`,
    ),
    content = `defmodule ${ApiNameCamel}.Accounts.AccountAccessGroup do
  @moduledoc """
  Ecto schema giving every member of an account an access group, there and in every account
  beneath it.

  ## Examples

      %${ApiNameCamel}.Accounts.AccountAccessGroup{}
      |> ${ApiNameCamel}.Accounts.AccountAccessGroup.changeset(%{account_id: account.id, group_id: "admins"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AccessGroup, Account}

  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          account_id: Ecto.UUID.t() | nil,
          group_id: String.t() | nil,
          account: Account.t() | nil,
          group: AccessGroup.t() | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "account_access_groups" do
    belongs_to(:account, Account)

    belongs_to(:group, AccessGroup,
      foreign_key: :group_id,
      references: :name,
      type: :string
    )

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates an account access group."
  def changeset(account_access_group, attrs) do
    account_access_group
    |> cast(attrs, [:account_id, :group_id])
    |> validate_required([:account_id, :group_id])
    |> unique_constraint([:account_id, :group_id])
  end
end
`;

  return generateFile(
    { dir, filename: "account_access_group.ex", content },
    "add_auth_account_access_group",
  );
};

/** The /api/accounts endpoints */
const add_auth_account_json_controller = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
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
  cannot be probed; a member whose role is too low gets 403.

  ## Examples

      get("/accounts", AccountJSONController, :index)
      post("/accounts", AccountJSONController, :create)
      put("/accounts/:id/parent", AccountJSONController, :move)
      post("/accounts/:id/members", AccountJSONController, :add_member)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  add_member only adds existing users, and never as another owner: ownership is transferred.
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.{Accounts, ApiSchemas}
  alias ${ApiNameCamel}.Accounts.User
  alias ${AppNameCamel}.AuthRepo, as: Repo

  action_fallback(${ApiNameCamel}.FallbackController)

  @admin ["owner", "admin"]
  @owner ["owner"]
  @grantable_roles ["member", "admin"]

  @doc false
  def __openapi__ do
    account = %{200 => ApiSchemas.data(ApiSchemas.account())}

    %{
      index: %{
        responses: %{200 => ApiSchemas.data(%{type: "array", items: ApiSchemas.account()})}
      },
      create: %{
        request: body(~w(name), %{name: name(), parent_account_id: uuid_or_null()}),
        responses: %{201 => ApiSchemas.data(ApiSchemas.account())}
      },
      update: %{request: body(~w(name), %{name: name()}), responses: account},
      move: %{
        request: body(~w(parent_account_id), %{parent_account_id: uuid_or_null()}),
        responses: account
      },
      transfer: %{request: body(~w(user_id), %{user_id: uuid()}), responses: account},
      members: %{
        responses: %{200 => ApiSchemas.data(%{type: "array", items: ApiSchemas.account_member()})}
      },
      add_member: %{
        request:
          body(~w(email), %{
            email: %{type: "string", format: "email"},
            role: %{type: "string", enum: @grantable_roles}
          }),
        responses: %{201 => ApiSchemas.data(ApiSchemas.account_member())}
      }
    }
  end

  defp body(required, properties),
    do: %{type: "object", required: required, properties: properties}

  defp name, do: %{type: "string", minLength: 1, maxLength: 120}
  defp uuid, do: %{type: "string", format: "uuid"}
  defp uuid_or_null, do: %{type: ["string", "null"], format: "uuid"}

  @doc "GET /api/accounts: every account the user can act in."
  def index(conn, _params),
    do: json(conn, %{data: Accounts.list_accounts(conn.assigns.current_user)})

  @doc "POST /api/accounts: creates an account, beneath parent_account_id when given."
  def create(%{assigns: %{current_user: user}} = conn, params) do
    with {:ok, account} <- Accounts.create_account(user, params) do
      conn |> put_status(:created) |> show(account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "PUT /api/accounts/:id: renames the account."
  def update(conn, %{"id" => id} = params) do
    with {:ok, account} <- authorize(conn, id, @admin),
         {:ok, account} <- Accounts.rename_account(account, params["name"]) do
      show(conn, account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "DELETE /api/accounts/:id: deletes an account with no sub-accounts."
  def delete(%{assigns: %{current_user: user}} = conn, %{"id" => id}) do
    with {:ok, account} <- authorize(conn, id, @owner),
         false <- Accounts.last_account?(user, account) && {:error, :last_account},
         {:ok, _account} <- Accounts.delete_account(account) do
      send_resp(conn, :no_content, "")
    else
      error -> fail(conn, error)
    end
  end

  @doc "PUT /api/accounts/:id/parent: moves the account; null makes it top-level."
  def move(conn, %{"id" => id, "parent_account_id" => parent_id}) do
    with {:ok, account} <- authorize(conn, id, @admin),
         {:ok, parent_id} <- authorize_parent(conn, parent_id),
         {:ok, account} <- Accounts.move_account(account, parent_id) do
      show(conn, account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "PUT /api/accounts/:id/owner: makes a member the owner."
  def transfer(conn, %{"id" => id, "user_id" => user_id}) do
    with {:ok, account} <- authorize(conn, id, @owner),
         %User{} = new_owner <- get_user(user_id) || {:error, :not_a_member},
         {:ok, account} <- Accounts.transfer_account_ownership(account, new_owner) do
      show(conn, account)
    else
      error -> fail(conn, error)
    end
  end

  @doc "GET /api/accounts/:id/members: direct members, then inherited ones."
  def members(conn, %{"id" => id}) do
    case Accounts.get_account(conn.assigns.current_user, id) do
      nil -> fail(conn, {:error, :not_found})
      account -> json(conn, %{data: Accounts.list_members(account)})
    end
  end

  @doc "POST /api/accounts/:id/members: adds an existing user."
  def add_member(conn, %{"id" => id} = params) do
    role = params["role"] || "member"

    with {:ok, account} <- authorize(conn, id, @admin),
         true <- role in @grantable_roles || {:error, :invalid_role},
         %User{} = user <- get_user_by_email(params["email"]) || {:error, :user_not_found},
         {:ok, member} <- Accounts.add_account_member(account, user, role) do
      conn |> put_status(:created) |> json(%{data: show_member(member, user)})
    else
      error -> fail(conn, error)
    end
  end

  @doc "DELETE /api/accounts/:id/members/:user_id: removes a direct member."
  def remove_member(conn, %{"id" => id, "user_id" => user_id}) do
    with {:ok, account} <- authorize(conn, id, @admin),
         %User{} = user <- get_user(user_id) || {:error, :inherited},
         {:ok, count} when count > 0 <- Accounts.remove_account_member(account, user) do
      send_resp(conn, :no_content, "")
    else
      {:ok, 0} -> fail(conn, {:error, :inherited})
      error -> fail(conn, error)
    end
  end

  defp authorize(%{assigns: %{current_user: user}}, id, roles) do
    case Accounts.get_account(user, id) do
      nil -> {:error, :not_found}
      account -> check_role(account, Accounts.effective_role(user, account.id) in roles)
    end
  end

  defp check_role(account, true), do: {:ok, account}
  defp check_role(_account, false), do: {:error, :forbidden}

  defp authorize_parent(_conn, nil), do: {:ok, nil}

  defp authorize_parent(%{assigns: %{current_user: user}}, parent_id) do
    if Accounts.account_admin?(user, parent_id),
      do: Ecto.UUID.cast(parent_id),
      else: {:error, :forbidden}
  end

  defp get_user(id) do
    case Ecto.UUID.cast(id) do
      {:ok, id} -> Repo.get(User, id)
      :error -> nil
    end
  end

  defp get_user_by_email(email) when is_binary(email), do: Accounts.get_user_by_email(email)
  defp get_user_by_email(_email), do: nil

  defp show(conn, account),
    do: json(conn, %{data: Accounts.describe_account(conn.assigns.current_user, account)})

  defp show_member(member, user),
    do: %{
      user_id: user.id,
      email: user.email,
      role: member.role,
      inherited: false,
      from_account_id: nil
    }

  defp fail(_conn, {:error, %Ecto.Changeset{}} = error), do: error

  defp fail(conn, {:error, reason}) do
    {status, message} = describe(reason)
    conn |> put_status(status) |> json(%{error: message})
  end

  defp describe(:not_found), do: {:not_found, "Not found"}
  defp describe(:user_not_found), do: {:not_found, "User not found"}
  defp describe(:forbidden), do: {:forbidden, "Forbidden"}

  defp describe(reason) when reason in [:cycle, :too_deep, :not_a_member, :invalid_role],
    do: {:unprocessable_entity, reason}

  defp describe(reason), do: {:conflict, reason}
end
`;

  return generateFile(
    { dir, filename: "account_json_controller.ex", content },
    "add_auth_account_json_controller",
  );
};

/** Limits a request to the account in its x-account-id header */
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
  Sets the account the request acts in, from the \`x-account-id\` header.

  Without the header the request continues with no account; tenant entities then answer 400.
  \`x-account-scope: subtree\` on a GET also includes the account's sub-accounts in reads.

  Run it after \`${ApiNameCamel}.Plugs.ApiAuth\`. The repo is one that limits its queries to an account,
  as \`immutable -gen\` sets up for an entity with \`tenant: true\`. A server process can serve
  several requests, so every request starts with no account.

  ## Examples

      plug(${ApiNameCamel}.Plugs.CurrentAccount, repo: MyApp.Repo)
  """
  @behaviour Plug

  import Plug.Conn
  import Phoenix.Controller, only: [json: 2]

  alias ${ApiNameCamel}.Accounts

  @impl Plug
  def init(opts), do: Keyword.fetch!(opts, :repo)

  @impl Plug
  def call(conn, repo) do
    repo.put_account_id(nil)

    case get_req_header(conn, "x-account-id") do
      [] -> conn
      [raw | _] -> select(conn, repo, Ecto.UUID.cast(raw), scope(conn))
    end
  end

  defp select(conn, _repo, :error, _scope), do: deny(conn, :bad_request, "Invalid account")
  defp select(conn, _repo, _id, :invalid), do: deny(conn, :bad_request, "Invalid account scope")
  defp select(conn, _repo, _id, :subtree_write),
    do: deny(conn, :bad_request, "Subtree scope is read-only")

  defp select(%{assigns: %{current_user: %{} = user}} = conn, repo, {:ok, id}, scope) do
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
    repo.put_account_id(id, include: Accounts.descendant_ids(id))
    assign(conn, :current_account_id, id)
  end

  defp scope(conn) do
    case {get_req_header(conn, "x-account-scope"), conn.method} do
      {[], _method} -> :self
      {["self" | _], _method} -> :self
      {["subtree" | _], "GET"} -> :subtree
      {["subtree" | _], _method} -> :subtree_write
      _other -> :invalid
    end
  end

  defp deny(conn, status, message),
    do: conn |> put_status(status) |> json(%{error: message}) |> halt()
end
`;

  return generateFile(
    { dir, filename: "current_account.ex", content },
    "add_auth_current_account_plug",
  );
};

export {
  add_auth_account_member,
  add_auth_account_access_group,
  add_auth_account_json_controller,
  add_auth_current_account_plug,
};
