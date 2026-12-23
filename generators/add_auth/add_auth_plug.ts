/**
 * Writes the require-access plug and its test.
 *
 * @module generators/add_auth/add_auth_plug
 * @example
 * ```ts
 * import { add_auth_plug } from "@/generators/add_auth/add_auth_plug";
 * add_auth_plug(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_require_access_plug = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${apiAppName}/plugs`),
    filename = "require_access.ex",
    content = `defmodule ${ApiNameCamel}.Plugs.RequireAccess do
  @moduledoc """
  Restricts routes to users holding any of the listed access tags or groups.

  ## App access

  A plain entry (atom or string) matches a tag or a group of that name: the database keeps tag
  and group names apart. Use \`tag:\` or \`group:\` to require only one kind. Run it after
  \`:fetch_current_user\`, inside a pipeline or a controller:

  | Plug | Passes with |
  | --- | --- |
  | \`plug ${ApiNameCamel}.Plugs.RequireAccess, ["invitations"]\` | a tag or a group named invitations |
  | \`plug ${ApiNameCamel}.Plugs.RequireAccess, [:finance, :admins, "billing:read"]\` | any of these, as a tag or a group |
  | \`plug ${ApiNameCamel}.Plugs.RequireAccess, tag: :admin\` | the admin tag only |
  | \`plug ${ApiNameCamel}.Plugs.RequireAccess, group: "admins"\` | the admins group only |
  | \`plug ${ApiNameCamel}.Plugs.RequireAccess, tag: "reports", group: "admins"\` | either |
  | \`plug ${ApiNameCamel}.Plugs.RequireAccess, tags: ["reports", "billing"], groups: ["admins"]\` | any of the tags or the group |

  Without \`through:\` only access given app-wide counts. To require two tags together, use the
  plug twice.

  ## Data owned by an account or a member

  The plug cannot know who owns the data, so the route says so with \`through:\`. Access held in an
  account then counts, as far as it reaches (see \`${ApiNameCamel}.Accounts.AccountAccess\`). With \`A\` and
  \`M\` saying where the owner is found:

  | Needs | App | Account | Member | Member within an account |
  | --- | --- | --- | --- | --- |
  | Tag or group | \`["x"]\` | \`["x", through: [account: A]]\` | \`["x", through: [member: M]]\` | \`["x", through: [account: A, member: M]]\` |
  | Tag only | \`[tag: "x"]\` | \`[tag: "x", through: [account: A]]\` | \`[tag: "x", through: [member: M]]\` | \`[tag: "x", through: [account: A, member: M]]\` |
  | Group only | \`[group: "g"]\` | \`[group: "g", through: [account: A]]\` | \`[group: "g", through: [member: M]]\` | \`[group: "g", through: [account: A, member: M]]\` |
  | Any of several | \`[tag: "x", group: "g"]\` | \`[tag: "x", group: "g", through: [account: A]]\` | \`[tag: "x", group: "g", through: [member: M]]\` | \`[tag: "x", group: "g", through: [account: A, member: M]]\` |

  Data owned by a member needs access with \`members: true\` in an account that person directly
  belongs to. Their own data does not.

  | Where the owner is | \`A\` | \`M\` |
  | --- | --- | --- |
  | On the row | \`{Note, :account_id}\` | \`{Document, :user_id}\` |
  | On a related row | \`{Comment, [:note, :account_id]}\` | \`{Comment, [:document, :user_id]}\` |
  | In the request | \`:account_id\` | \`:user_id\` |
  | The selected account (\`${ApiNameCamel}.Plugs.CurrentAccount\`) | \`:current\` | |
  | Every owner the user can reach | \`:list\` | \`:list\` |

  Prefer the row. An id in the request only fits a route about that account or user: a caller can
  name their own account and ask for another account's row.

  ## Examples

  In a controller over account-owned rows, \`show\` reads the account from the row itself, never
  from the request. \`create\` has no row yet, so it uses the selected account. \`index\` lists across
  every account the user can reach:

      defmodule MyAppWeb.NoteController do
        alias MyApp.Note

        alias ${ApiNameCamel}.Plugs.RequireAccess

        plug RequireAccess, [tag: "notes:read", through: [account: {Note, :account_id}]]
             when action in [:show]

        plug RequireAccess, [tag: "notes:write", through: [account: :current]]
             when action in [:create]

        plug RequireAccess, [tag: "notes:read", through: [account: :list]]
             when action in [:index]
      end

  A row owned by a member:

      plug RequireAccess, tag: "documents:read", through: [member: {Document, :user_id}]

  A row owned by a member, who must belong to the row's own account:

      plug RequireAccess,
        tag: "timesheets:read",
        through: [account: {Timesheet, :account_id}, member: {Timesheet, :user_id}]

  An owner found on a related row:

      plug RequireAccess, tag: "notes:read", through: [account: {Comment, [:note, :account_id]}]

  An id with another name in the route, on a table in another database:

      plug RequireAccess,
        tag: "reports:read",
        through: [account: {Report, :account_id}, id: "report_id", repo: MyApp.ReportsRepo]

  ## Lists

  A plug cannot filter rows. \`:list\` passes when the user can reach at least one owner, and the
  controller must filter by \`conn.assigns.access\`: \`:all\` for app access, otherwise
  \`%{accounts: ids, members: ids, pairs: [{account_id, member_id}]}\`. When account and member are
  both set, filter by the pairs.

  ## Answers

    * 401 without a user
    * 400 when an id is missing or malformed, or no account is selected for \`:current\`
    * 404 when a row is missing or not allowed, so ids cannot be probed
    * 403 otherwise

  A request naming several rows needs access to all of them. An app tag or group passes a
  \`through:\` route for any owner, when the route names it.
  """
  @behaviour Plug

  import ${ApiNameCamel}.Plugs.Deny, only: [deny: 3]
  import Plug.Conn, only: [assign: 3]

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.Reach
  alias ${ApiNameCamel}.Plugs.RequireAccess.Through

  @impl Plug
  def init([_ | _] = requirements) do
    {through, names} = Enum.split_with(requirements, &match?({:through, _}, &1))
    by_kind = names |> Enum.flat_map(&normalize/1) |> Enum.group_by(&elem(&1, 0), &elem(&1, 1))

    require_any!(%{
      tags: Map.get(by_kind, :tag, []),
      groups: Map.get(by_kind, :group, []),
      through: Through.init(through)
    })
  end

  def init(other), do: invalid!(other)

  @impl Plug
  def call(%{assigns: %{current_user: %{} = user}} = conn, requirements) do
    case Accounts.user_has_access?(user, requirements.tags, requirements.groups) do
      true -> assign_list(conn, requirements.through, :all)
      false -> check_owners(conn, user, requirements)
    end
  end

  def call(conn, _requirements), do: deny(conn, :unauthorized, "Not authenticated")

  defp check_owners(conn, _user, %{through: nil}), do: deny(conn, :forbidden, "Forbidden")

  defp check_owners(conn, user, %{tags: tags, groups: groups, through: through}) do
    with {:ok, owners} <- Through.owners(conn, through),
         {:ok, pairs} <- user |> Reach.of(tags, groups) |> reach_all(user, owners) do
      assign_list(conn, through, pairs)
    else
      {:error, :bad_request} -> deny(conn, :bad_request, "Owner required")
      {:error, _refused} -> refuse(conn, Through.row?(through))
    end
  end

  defp reach_all(reach, user, owners) do
    matches = Enum.map(owners, &Reach.matches(reach, user, &1))

    case Enum.any?(matches, &Enum.empty?/1) do
      true -> {:error, :out_of_reach}
      false -> {:ok, matches |> Enum.concat() |> Enum.uniq()}
    end
  end

  defp refuse(conn, true), do: deny(conn, :not_found, "Not found")
  defp refuse(conn, false), do: deny(conn, :forbidden, "Forbidden")

  defp assign_list(conn, through, allowed) do
    case Through.list?(through) do
      true -> assign(conn, :access, show_list(allowed))
      false -> conn
    end
  end

  defp show_list(:all), do: :all

  defp show_list(pairs) do
    {accounts, members} = Enum.unzip(pairs)

    %{
      accounts: Enum.uniq(accounts),
      members: members |> Enum.reject(&is_nil/1) |> Enum.uniq(),
      pairs: pairs
    }
  end

  defp require_any!(%{tags: [], groups: []} = requirements), do: invalid!(requirements)
  defp require_any!(requirements), do: requirements

  defp normalize({kind, name}) when kind in [:tag, :group], do: [{kind, name_string(name)}]
  defp normalize({:tags, [_ | _] = names}), do: Enum.map(names, &{:tag, name_string(&1)})
  defp normalize({:groups, [_ | _] = names}), do: Enum.map(names, &{:group, name_string(&1)})
  defp normalize(name), do: [{:tag, name_string(name)}, {:group, name_string(name)}]

  defp name_string(name) when is_binary(name) and byte_size(name) > 0, do: name

  defp name_string(name) when is_atom(name) and name not in [nil, true, false],
    do: Atom.to_string(name)

  defp name_string(name), do: invalid!(name)

  defp invalid!(value) do
    raise ArgumentError,
          "RequireAccess expects a non-empty list of tags or group: entries, got: #{inspect(value)}"
  end
end
`;

  return generateFile({ dir, filename, content }, "add_auth_require_access_plug");
};

const add_auth_require_access_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/test/${apiAppName}/plugs`),
    filename = "require_access_test.exs",
    content = `defmodule ${ApiNameCamel}.Plugs.RequireAccessTest do
  use ExUnit.Case, async: true
  @moduletag :db

  import Plug.Conn
  import Phoenix.ConnTest, only: [build_conn: 0]

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{AccessGroup, AccessTag, GroupTag, UserAccess}
  alias ${ApiNameCamel}.Plugs.RequireAccess

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
    ["reports", "billing", "other"]
    |> Enum.each(&Repo.insert!(%AccessTag{name: &1}, on_conflict: :nothing))
    Repo.insert!(%AccessGroup{name: "admins"})
    Repo.insert!(%GroupTag{group_id: "admins", tag_id: "billing"})
    {:ok, user: user()}
  end

  defp user do
    {:ok, user} =
      Accounts.register_user(%{
        email: "user#{System.unique_integer([:positive])}@example.com",
        password: "a valid long password"
      })

    user
  end

  defp grant(user, tag, group \\\\ nil),
    do: Repo.insert!(%UserAccess{user_id: user.id, tag_id: tag, group_id: group})

  defp run(user, requirements, format \\\\ "json") do
    build_conn()
    |> Phoenix.Controller.put_format(format)
    |> assign(:current_user, user)
    |> RequireAccess.call(RequireAccess.init(requirements))
  end

  test "allows a direct tag", %{user: user} do
    grant(user, "reports")
    refute run(user, ["billing", "reports"]).halted
  end

  test "allows atom tags", %{user: user} do
    grant(user, "reports")
    refute run(user, [:reports]).halted
  end

  test "allows a group member", %{user: user} do
    grant(user, "billing", "admins")
    refute run(user, ["other", group: "admins"]).halted
  end

  test "a plain name matches a group", %{user: user} do
    grant(user, "billing", "admins")
    refute run(user, [:admins]).halted
  end

  test "a tag held through a group satisfies a tag requirement", %{user: user} do
    grant(user, "billing", "admins")
    refute run(user, ["billing"]).halted
  end

  test "a direct tag does not imply group membership", %{user: user} do
    grant(user, "billing")
    assert run(user, [group: "admins"]).status == 403
  end

  test "ignores grants whose tag left the group", %{user: user} do
    grant(user, "reports", "admins")
    assert run(user, ["reports"]).status == 403
    assert run(user, [group: "admins"]).status == 403
  end

  test "ignores another user's grants", %{user: user} do
    grant(user(), "reports")
    assert run(user, ["reports"]).status == 403
  end

  test "returns 403 json without leaking requirements", %{user: user} do
    conn = run(user, ["reports"])
    assert conn.halted
    assert conn.status == 403
    assert conn.resp_body == ~s({"error":"Forbidden"})
  end

  test "returns plain text for html", %{user: user} do
    conn = run(user, ["reports"], "html")
    assert conn.status == 403
    assert conn.resp_body == "Forbidden"
  end

  test "returns 401 without a user" do
    conn = run(nil, ["reports"])
    assert conn.halted
    assert conn.status == 401
  end

  test "rejects empty or invalid requirements" do
    [[], nil, [""], [nil], [true], [group: ""], [123]]
    |> Enum.each(&assert_raise(ArgumentError, fn -> RequireAccess.init(&1) end))
  end
end
`;

  return generateFile({ dir, filename, content }, "add_auth_require_access_test");
};

const add_auth_plug = async (apiAppData: ApiAppData) => {
  const files = await Promise.all([
    add_auth_require_access_plug(apiAppData),
    add_auth_require_access_test(apiAppData),
  ]);

  return files.flat();
};

export { add_auth_plug };
