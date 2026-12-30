/**
 * Writes what a plan allows: its limits, which the auth app asks before someone joins an account.
 *
 * @module generators/add_payments/gen_payments_limits
 * @example
 * ```ts
 * import { gen_payments_limits } from "@/generators/add_payments/gen_payments_limits";
 * await gen_payments_limits(paymentsAppData(appData));
 * ```
 */
import { existsSync } from "fs";
import { log } from "@/utils/logger";
import { join } from "@/utils/path";
import { generateFile } from "..";
import { PaymentsAppData } from "./payments_app_data";
import { auth_logs_changes } from "./gen_payments_plan_notices";

const limits = ({ Web, BillingApp }: PaymentsAppData) => `defmodule ${Web}.Payments.Limits do
  @moduledoc """
  What an account's plan allows, read from the plan's limits. The app names its own limits and
  asks for them here; "members" is enforced by the billing and auth apps:

      %{"members" => 5, "projects" => 20}

  A limit the plan does not name is no limit, but a plan for one person (audience "solo") holds one
  member. An account without a plan gets the free ones:

      config :${BillingApp}, :free_limits, %{"members" => 3}

  ## Examples

      ${Web}.Payments.Limits.of(account_id)
      ${Web}.Payments.Limits.get(account_id, "projects")
      # => 20, or nil for no limit

  "members" counts each person once, over every account the plan covers. Where a plan from above
  covers an account that has its own, there must be room in both. A plan whose payment page is open
  counts as well, so nobody joins who would not fit once it is paid. The auth app asks
  \`allow_member/2\` before someone joins or an account moves, through its :member_limit setting.
  """
  alias ${Web}.Payments
  alias ${Web}.Payments.{Members, Subscriptions}

  @doc "Every limit of the plan the account goes by, its own or one from above that covers it"
  def of(account_id), do: account_id |> Subscriptions.current() |> limits()

  @doc "One limit, or nil when there is none"
  def get(account_id, name), do: account_id |> of() |> Map.get(name)

  @doc """
  :ok when the person fits in the account's plan. user_id is nil for someone not registered yet. A
  list is the people of an account that moves beneath this one: they count when the plan covers it
  """
  def allow_member(account_id, user_ids) when is_list(user_ids) do
    (covering(account_id) ++ Subscriptions.opening(account_id))
    |> Enum.filter(&(&1.plan.coverage == "subtree"))
    |> room_in_all(account_id, user_ids)
  end

  def allow_member(account_id, user_id) do
    held = with [] <- covering(account_id), do: [nil]
    room_in_all(held ++ Subscriptions.opening(account_id), account_id, [user_id])
  end

  defp covering(account_id) do
    [Subscriptions.held(account_id) | Payments.active_subscriptions(account_id)]
    |> Enum.reject(&is_nil/1)
    |> Enum.uniq_by(& &1.id)
  end

  defp room_in_all(subscriptions, account_id, joining) do
    subscriptions
    |> Enum.map(&room(&1, account_id, joining))
    |> Enum.find(:ok, &(&1 != :ok))
  end

  defp room(subscription, account_id, joining) do
    covered = covered_people(subscription, account_id)

    if joining -- covered == [] or
         within?(limits(subscription), length(Enum.uniq(covered ++ joining))),
       do: :ok,
       else: {:error, :member_limit}
  end

  @doc "true when everyone the plan would cover fits in it"
  def fits?(plan, account_id),
    do: plan |> plan_limits() |> within?(Members.count(account_id, plan.coverage))

  defp within?(%{"members" => limit}, count) when is_integer(limit), do: count <= limit
  defp within?(_no_member_limit, _count), do: true

  defp limits(nil), do: Application.get_env(:${BillingApp}, :free_limits, %{})
  defp limits(%{plan: plan}), do: plan_limits(plan)

  defp plan_limits(%{audience: "solo"} = plan), do: Map.put_new(plan.limits || %{}, "members", 1)
  defp plan_limits(plan), do: plan.limits || %{}

  defp covered_people(nil, account_id), do: Members.people(account_id, "self")

  defp covered_people(%{plan: plan, billing_account_id: billing_id}, _account_id),
    do: billing_id |> Payments.account_id() |> Members.people(plan.coverage)
end
`;

const limits_test = ({
  Web,
  AuthWeb,
  AuthRepo,
  Repo,
  AuthAppAtom,
  BillingApp,
}: PaymentsAppData) => `defmodule ${Web}.Payments.LimitsTest do
  @moduledoc "What a plan allows, and that an account takes no more members than that"
  use ${Web}.ConnCase, async: false

  import ${AuthWeb}.AuthTestHelpers, only: [by: 0, by: 1]

  alias Ecto.Adapters.SQL.Sandbox

  alias ${AuthWeb}.Accounts
  alias ${AuthWeb}.Accounts.{Account, AccountInvitations, User}

  alias ${AuthRepo}, as: AuthRepo

  alias ${Repo}, as: Repo

  alias ${Web}.Payments
  alias ${Web}.Payments.Gateway.Fake
  alias ${Web}.Payments.{Limits, Subscriptions}

  setup do
    :ok = Sandbox.checkout(AuthRepo)
    :ok = Sandbox.checkout(Repo)
    Application.put_env(${AuthAppAtom}, :member_limit, {Limits, :allow_member})
    on_exit(fn -> Application.put_env(${AuthAppAtom}, :member_limit, nil) end)

    owner = user()
    {:ok, owner: owner, group: account("Group", owner)}
  end

  defp user,
    do: AuthRepo.insert!(%User{email: "member#{System.unique_integer([:positive])}@example.com"})

  defp account(name, owner, parent \\\\ nil),
    do:
      AuthRepo.insert!(%Account{
        name: name,
        owner_id: owner.id,
        parent_account_id: parent && parent.id
      })

  defp plan(name, limits, more \\\\ %{}) do
    attrs = Map.merge(%{"name" => name, "price" => "10.00", "limits" => limits}, more)
    {:ok, plan} = Payments.create_plan("subscription", nil, attrs)
    plan
  end

  defp order(account, plan),
    do: %{"account_id" => account.id, "plan_kind" => "subscription", "plan_id" => plan.id}

  defp subscribe(owner, account, plan) do
    {:ok, payment} = Payments.checkout(owner, order(account, plan))
    Fake.complete(payment.checkout_id)
    {:ok, _payment} = Payments.sync_payment(payment.id)
  end

  defp add(account), do: Accounts.add_account_member(account, user(), by())

  test "a plan's own limits are answered by name", %{owner: owner, group: group} do
    subscribe(owner, group, plan("Two", %{"members" => 2, "projects" => 7}))

    assert Limits.of(group.id) == %{"members" => 2, "projects" => 7}
    assert Limits.get(group.id, "projects") == 7
    assert Limits.get(group.id, "unnamed") == nil
  end

  test "one member too many is refused, and fits again once someone leaves", %{
    owner: owner,
    group: group
  } do
    subscribe(owner, group, plan("Two", %{"members" => 2}))
    member = user()

    assert {:ok, _member} = Accounts.add_account_member(group, member, by())
    assert {:error, :member_limit} = add(group)
    assert {:error, :member_limit} = AccountInvitations.invite(group, %{}, by(owner))

    {:ok, 1} = Accounts.remove_account_member(group, member, by())
    assert {:ok, _member} = add(group)
  end

  test "a plan covering subaccounts counts each person once over all of them", %{
    owner: owner,
    group: group
  } do
    [east, west] = [account("East", owner, group), account("West", owner, group)]
    subscribe(owner, group, plan("Tree", %{"members" => 2}, %{"coverage" => "subtree"}))
    member = user()

    assert {:ok, _member} = Accounts.add_account_member(east, member, by())
    assert {:ok, _member} = Accounts.add_account_member(west, member, by())
    assert {:error, :member_limit} = add(west)
  end

  test "an account whose people do not fit does not move beneath the plan", %{
    owner: owner,
    group: group
  } do
    subscribe(owner, group, plan("Two", %{"members" => 2}, %{"coverage" => "subtree"}))
    [crowd, pair] = [account("Crowd", owner), account("Pair", owner)]
    for joining <- [crowd, crowd, pair], do: {:ok, _member} = add(joining)

    assert {:error, :member_limit} = Accounts.move_account(crowd, group.id, by())
    assert {:ok, _moved} = Accounts.move_account(pair, group.id, by())
  end

  test "an invited user joins until the plan is full", %{owner: owner, group: group} do
    {:ok, first} = AccountInvitations.invite(group, %{}, by(owner))
    {:ok, second} = AccountInvitations.invite(group, %{}, by(owner))
    subscribe(owner, group, plan("Two", %{"members" => 2}))

    assert {:ok, _member} = AccountInvitations.join(user(), first.token)
    assert {:error, :member_limit} = AccountInvitations.join(user(), second.token)
  end

  test "a plan too small for the account is not sold or switched to", %{
    owner: owner,
    group: group
  } do
    small = plan("Small", %{"members" => 1})
    {:ok, _member} = add(group)

    assert {:error, :too_many_members} = Payments.checkout(owner, order(group, small))

    subscribe(owner, group, plan("Open", %{}))
    switch = %{"account_id" => group.id, "plan_id" => small.id}
    assert {:error, :too_many_members} = Subscriptions.preview(owner, switch)
    assert {:error, :too_many_members} = Subscriptions.switch(owner, switch)
  end

  test "a plan for one person holds one", %{owner: owner, group: group} do
    solo = plan("Solo", %{"projects" => 3}, %{"audience" => "solo"})
    subscribe(owner, group, solo)
    assert Limits.of(group.id) == %{"members" => 1, "projects" => 3}
    assert {:error, :member_limit} = add(group)

    crew = account("Crew", owner)
    {:ok, _member} = add(crew)
    assert {:error, :too_many_members} = Payments.checkout(owner, order(crew, solo))
  end

  test "nobody joins who would not fit once the open page is paid", %{owner: owner, group: group} do
    {:ok, _payment} = Payments.checkout(owner, order(group, plan("Two", %{"members" => 2})))
    assert {:ok, _member} = add(group)
    assert {:error, :member_limit} = add(group)
  end

  test "a covering plan's limit also counts beneath an account with its own plan", %{
    owner: owner,
    group: group
  } do
    sub = account("Sub", owner)
    subscribe(owner, sub, plan("Own", %{}))
    subscribe(owner, group, plan("Two", %{"members" => 2}, %{"coverage" => "subtree"}))
    {:ok, _moved} = Accounts.move_account(sub, group.id, by())

    assert {:ok, _member} = add(sub)
    assert {:error, :member_limit} = add(sub)
  end

  test "an account without a plan gets the free limits, or none", %{group: group} do
    assert Limits.of(group.id) == %{}
    assert {:ok, _member} = add(group)

    Application.put_env(:${BillingApp}, :free_limits, %{"members" => 2})
    on_exit(fn -> Application.delete_env(:${BillingApp}, :free_limits) end)
    assert {:error, :member_limit} = add(group)
  end

  test "a member limit is a whole number above 0" do
    for wrong <- ["5", 0, 1.5] do
      attrs = %{"name" => "Wrong", "price" => "1.00", "limits" => %{"members" => wrong}}
      assert {:error, %{errors: [limits: _]}} = Payments.create_plan("subscription", nil, attrs)
    end
  end
end
`;

/** An auth app made before member limits lets anyone in, so the tests of that do not apply to it */
const auth_asks_for_limits = ({ AuthLibDir }: PaymentsAppData) =>
  existsSync(join(AuthLibDir, "accounts/member_limit.ex"));

const gen_payments_limits = async (data: PaymentsAppData) => {
  const { PaymentsDir, TestDir } = data,
    enforced = auth_asks_for_limits(data),
    files: [string, string, string][] = [
      [PaymentsDir, "limits.ex", limits(data)],
      ...(enforced && auth_logs_changes(data)
        ? [[TestDir, "limits_test.exs", limits_test(data)] as [string, string, string]]
        : []),
    ];
  if (!enforced)
    log(
      { level: 1, color: "YELLOW" },
      "\nThis auth app does not ask for plan limits: checkout and switching check a plan's member limit, adding a member does not.\n",
    );
  return Promise.all(
    files.map(([dir, filename, content]) =>
      generateFile({ dir, filename, content }, "gen_payments_limits"),
    ),
  ).then((all) => all.flat());
};

export { gen_payments_limits };
