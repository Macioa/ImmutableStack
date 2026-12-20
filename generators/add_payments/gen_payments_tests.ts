/**
 * Writes the payments context and controller tests.
 *
 * @module generators/add_payments/gen_payments_tests
 * @example
 * ```ts
 * import { gen_payments_tests } from "@/generators/add_payments/gen_payments_tests";
 * gen_payments_tests(paymentsAppData(appData));
 * ```
 */
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

/** Runs on the Fake gateway (config/test.exs): no keys, no network. Users and accounts live in auth */
const setup = ({
  Web,
  Repo,
  AuthWeb,
  AuthRepo,
}: PaymentsAppData) => `  alias Ecto.Adapters.SQL.Sandbox

  alias ${AuthWeb}.Accounts.{Account, User}

  alias ${AuthRepo}, as: AuthRepo

  alias ${Repo}, as: Repo

  alias ${Web}.Payments
  alias ${Web}.Payments.Gateway.Fake

  setup do
    :ok = Sandbox.checkout(AuthRepo)
    :ok = Sandbox.checkout(Repo)
    plans = Payments.Seeds.seed_plans()
    owner = user()
    master = account("Master", owner)
    sub = account("Sub", owner, master)
    {:ok, owner: owner, master: master, sub: sub, plans: plans}
  end

  defp user, do: AuthRepo.insert!(%User{email: "payer#{System.unique_integer([:positive])}@example.com"})

  defp account(name, owner, parent \\\\ nil),
    do: AuthRepo.insert!(%Account{name: name, owner_id: owner.id, parent_account_id: parent && parent.id})

`;

const context_test = (data: PaymentsAppData) => `defmodule ${data.Web}.PaymentsTest do
  use ${data.Web}.ConnCase, async: false

${setup(data)}
  defp buy(user, account, %{__struct__: schema} = plan) do
    kind = if schema == Payments.SubscriptionPlan, do: "subscription", else: "purchase"
    {:ok, payment} = Payments.checkout(user, %{"account_id" => account.id, "plan_kind" => kind, "plan_id" => plan.id})
    Fake.complete(payment.checkout_id)
    {:ok, payment} = Payments.sync_payment(payment.id)
    payment
  end

  defp names(records), do: records |> Enum.map(& &1.plan.name) |> Enum.sort()

  describe "coverage" do
    test "a self plan covers only the account that holds it", %{owner: owner, master: master, sub: sub, plans: plans} do
      buy(owner, sub, plans["Individual Monthly"])
      assert names(Payments.active_subscriptions(sub.id)) == ["Individual Monthly"]
      assert Payments.active_subscriptions(master.id) == []
    end

    test "a subtree plan held by the master covers its subaccounts", %{owner: owner, master: master, sub: sub, plans: plans} do
      buy(owner, master, plans["Team Monthly"])
      buy(owner, master, plans["Team Toolkit"])
      assert names(Payments.active_subscriptions(sub.id)) == ["Team Monthly"]
      assert names(Payments.purchases(sub.id)) == ["Team Toolkit"]
    end

    test "a self plan held by the master does not reach its subaccounts", %{owner: owner, master: master, sub: sub, plans: plans} do
      buy(owner, master, plans["Single Report"])
      assert names(Payments.purchases(master.id)) == ["Single Report"]
      assert Payments.purchases(sub.id) == []
    end

    test "nothing from another tree", %{owner: owner, master: master, plans: plans} do
      buy(owner, master, plans["Team Monthly"])
      assert Payments.active_subscriptions(account("Other", user()).id) == []
    end

    test "an account's own plan is offered to its subaccounts only", %{master: master, sub: sub} do
      {:ok, own} = Payments.create_plan("purchase", master.id, %{"name" => "Master Only", "price" => "0.01"})
      assert own.id in Enum.map(Payments.list_purchase_plans(sub.id), & &1.id)
      refute own.id in Enum.map(Payments.list_purchase_plans(account("Other", user()).id), & &1.id)
    end
  end

  describe "subscriptions" do
    test "checkout starts it, paying makes it active with its periods", %{owner: owner, master: master, sub: sub, plans: plans} do
      {:ok, payment} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => plans["Individual Monthly"].id})
      assert %{mode: :subscription, tenant: tenant} = Fake.last_request()
      assert tenant == master.id
      assert Payments.active_subscriptions(sub.id) == []

      Fake.complete(payment.checkout_id)
      assert {:ok, %{status: "paid", paid_at: %DateTime{}}} = Payments.sync_payment(payment.id)
      assert [%{status: "active", current_period_end: %DateTime{}, tenant_id: ^tenant}] = Payments.active_subscriptions(sub.id)
    end

    test "a webhook's subscription status is read back from the provider", %{owner: owner, sub: sub, plans: plans} do
      buy(owner, sub, plans["Individual Monthly"])
      [subscription] = Payments.active_subscriptions(sub.id)

      Fake.set_subscription_status(subscription.provider_subscription_id, "past_due")
      assert {:ok, _} = Payments.sync_provider_ids(subscription.provider, [subscription.provider_subscription_id])
      assert Payments.active_subscriptions(sub.id) == []
    end

    test "canceling ends access", %{owner: owner, sub: sub, plans: plans} do
      buy(owner, sub, plans["Individual Monthly"])
      [subscription] = Payments.active_subscriptions(sub.id)
      assert {:ok, %{status: "canceled", canceled_at: %DateTime{}}} = Payments.cancel_subscription(subscription)
      assert Payments.active_subscriptions(sub.id) == []
    end

    test "a trial counts until trial_end", %{owner: owner, sub: sub} do
      {:ok, plan} = Payments.create_plan("subscription", nil, %{"name" => "Trial", "price" => "0.01", "trial_days" => 7})
      buy(owner, sub, plan)
      assert [%{status: "trialing"} = subscription] = Payments.active_subscriptions(sub.id)

      subscription
      |> Payments.Subscription.changeset(%{trial_end: DateTime.add(DateTime.utc_now(), -1, :day)})
      |> Repo.update!()

      assert Payments.active_subscriptions(sub.id) == []
    end
  end

  describe "purchases" do
    test "a refunded purchase no longer covers the account", %{owner: owner, sub: sub, plans: plans} do
      payment = buy(owner, sub, plans["Single Report"])
      assert [_] = Payments.purchases(sub.id)
      assert {:ok, %{status: "refunded"}} = Payments.refund(payment)
      assert Payments.purchases(sub.id) == []
    end
  end

  describe "checkout" do
    test "refuses accounts the user does not manage, plans of other trees and unknown providers", %{owner: owner, sub: sub, plans: plans} do
      pro = plans["Individual Monthly"]
      other = account("Other", user())
      {:ok, foreign} = Payments.create_plan("purchase", other.id, %{"name" => "Foreign", "price" => "0.01"})

      assert {:error, :forbidden} = Payments.checkout(user(), %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => pro.id})
      assert {:error, :plan_not_found} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "purchase", "plan_id" => foreign.id})
      assert {:error, :unknown_provider} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => pro.id, "provider" => "nope"})
    end
  end

  describe "seeds" do
    test "build every scenario at $0.01, once" do
      :ok = Payments.Seeds.run()
      :ok = Payments.Seeds.run()

      demo = AuthRepo.get_by!(User, email: "demo@example.com")
      [east, west] = Enum.map(["Acme East", "Acme West"], &AuthRepo.get_by!(Account, name: &1, owner_id: demo.id))
      acme = AuthRepo.get_by!(Account, name: "Acme", owner_id: demo.id)

      assert names(Payments.active_subscriptions(east.id)) == ["Individual Monthly", "Team Monthly"]
      assert names(Payments.active_subscriptions(west.id)) == ["Team Monthly"]
      assert names(Payments.purchases(west.id)) == ["Single Report", "Team Toolkit"]
      assert names(Payments.purchases(east.id)) == ["Team Toolkit"]

      assert length(Payments.list_payments(east.id)) == 2
      assert length(Payments.list_payments(acme.id)) == 2
      assert length(Payments.list_payments(west.id)) == 1
      assert Enum.all?(Payments.list_payments(acme.id), &(Decimal.equal?(&1.amount, "0.01") and &1.status == "paid"))
    end
  end
end
`;

const controller_test = (
  data: PaymentsAppData,
) => `defmodule ${data.Web}.PaymentsJSONControllerTest do
  use ${data.Web}.ConnCase, async: false

  alias Ithibati.Identity.Sessions

${setup(data)}
  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  test "requires sign in", %{sub: sub} do
    assert build_conn() |> get("/api/payments/plans", %{account_id: sub.id}) |> response(401)
  end

  test "lists the plans offered to an account", %{owner: owner, sub: sub} do
    %{"data" => %{"subscription_plans" => subscriptions, "purchase_plans" => purchases}} =
      owner |> api() |> get("/api/payments/plans", %{account_id: sub.id}) |> json_response(200)

    assert length(subscriptions) == 2 and length(purchases) == 2
  end

  test "refuses another user's account", %{sub: sub} do
    assert user() |> api() |> get("/api/payments/plans", %{account_id: sub.id}) |> response(403)
  end

  test "adds an account's own plan", %{owner: owner, master: master} do
    plan = %{name: "Custom", price: "0.01", coverage: "subtree"}
    %{"data" => %{"name" => "Custom", "coverage" => "subtree"}} =
      owner |> api() |> post("/api/payments/plans", %{kind: "purchase", account_id: master.id, plan: plan}) |> json_response(201)
  end

  test "checkout, pay, then entitlements and payments", %{owner: owner, master: master, sub: sub, plans: plans} do
    params = %{account_id: master.id, plan_kind: "subscription", plan_id: plans["Team Monthly"].id}

    %{"data" => %{"id" => id, "checkout_id" => checkout_id, "status" => "pending"}} =
      owner |> api() |> post("/api/payments/checkout", params) |> json_response(201)

    Fake.complete(checkout_id)
    %{"data" => %{"status" => "paid"}} = owner |> api() |> get("/api/payments/#{id}") |> json_response(200)

    %{"data" => %{"subscriptions" => [%{"status" => "active", "plan" => %{"name" => "Team Monthly"}}], "purchases" => []}} =
      owner |> api() |> get("/api/payments/entitlements", %{account_id: sub.id}) |> json_response(200)

    %{"data" => [%{"id" => ^id}]} = owner |> api() |> get("/api/payments", %{account_id: master.id}) |> json_response(200)
  end
end
`;

const gen_payments_tests = async (data: PaymentsAppData) =>
  Promise.all([
    generateFile(
      { dir: data.TestDir, filename: "payments_test.exs", content: context_test(data) },
      "gen_payments_tests",
    ),
    generateFile(
      {
        dir: data.TestDir,
        filename: "payments_json_controller_test.exs",
        content: controller_test(data),
      },
      "gen_payments_tests",
    ),
  ]).then((files) => files.flat());

export { gen_payments_tests };
