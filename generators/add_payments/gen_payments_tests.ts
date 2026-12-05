import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

// Runs on the Fake gateway (config/test.exs): no keys, no network
const setup = ({ Web, Repo }: PaymentsAppData) => `  alias Ithibati.Identity.Sessions
  alias ${Web}.Accounts.{Account, User}
  alias ${Web}.Payments
  alias ${Web}.Payments.Gateway.Fake
  alias ${Repo}, as: Repo

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(Repo)
    Payments.Seeds.run(Repo)
    owner = user()
    master = account("Master", owner)
    sub = account("Sub", owner, master)
    {:ok, owner: owner, master: master, sub: sub}
  end

  defp user, do: Repo.insert!(%User{email: "payer#{System.unique_integer([:positive])}@example.com"})

  defp account(name, owner, parent \\\\ nil),
    do: Repo.insert!(%Account{name: name, owner_id: owner.id, parent_account_id: parent && parent.id})
`;

const context_test = (data: PaymentsAppData) => `defmodule ${data.Web}.PaymentsTest do
  use ${data.Web}.ConnCase, async: false

${setup(data)}
  defp plan(kind, account_id) do
    {:ok, plan} =
      Payments.create_plan(kind, %{
        "name" => "#{kind} #{System.unique_integer([:positive])}",
        "price" => "5.00",
        "interval" => "year",
        "account_id" => account_id
      })

    plan
  end

  describe "seeds" do
    test "offer a sample subscription and purchase plan to every account", %{sub: sub} do
      assert [%{name: "Pro Monthly", interval: "month", trial_days: 14}] = Payments.list_subscription_plans(sub.id)
      assert [%{name: "Lifetime Pass"}] = Payments.list_purchase_plans(sub.id)
    end

    test "run twice without duplicating plans", %{sub: sub} do
      Payments.Seeds.run(Repo)
      assert length(Payments.list_subscription_plans(sub.id)) == 1
    end
  end

  describe "tenancy" do
    test "a master account's plans reach its subaccounts but not other trees", %{master: master, sub: sub} do
      own = plan("purchase", master.id)
      stranger = account("Other", user())

      assert own.id in Enum.map(Payments.list_purchase_plans(sub.id), & &1.id)
      refute own.id in Enum.map(Payments.list_purchase_plans(stranger.id), & &1.id)
    end

    test "a subaccount's plans stay out of its parent", %{master: master, sub: sub} do
      own = plan("subscription", sub.id)
      refute own.id in Enum.map(Payments.list_subscription_plans(master.id), & &1.id)
    end

    test "the master account is the tenant", %{master: master, sub: sub} do
      assert Payments.tenant(sub.id) == master.id
      assert Payments.tenant(master.id) == master.id
    end

    test "owning an ancestor manages its subaccounts", %{owner: owner, sub: sub} do
      assert Payments.can_manage?(owner, sub.id)
      refute Payments.can_manage?(user(), sub.id)
    end
  end

  describe "checkout" do
    test "a subscription opens a provider checkout for the master tenant", %{owner: owner, master: master, sub: sub} do
      [pro] = Payments.list_subscription_plans(sub.id)

      assert {:ok, payment} =
               Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => pro.id})

      assert %{status: "pending", checkout_url: "https://checkout.invalid/" <> _} = payment
      assert %{mode: :subscription, tenant: tenant, interval: "month", trial_days: 14} = Fake.last_request()
      assert tenant == master.id
    end

    test "paying marks the payment paid and the account subscribed", %{owner: owner, sub: sub} do
      [pro] = Payments.list_subscription_plans(sub.id)
      {:ok, payment} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => pro.id})
      refute Payments.subscribed?(sub.id, pro.id)

      Fake.complete(payment.checkout_id)
      assert {:ok, [%{status: "paid", provider_subscription_id: "fake_sub_" <> _}]} =
               Payments.sync_provider_ids(payment.provider, [payment.checkout_id])

      assert Payments.subscribed?(sub.id, pro.id)
    end

    test "a paid purchase can be refunded", %{owner: owner, sub: sub} do
      [pass] = Payments.list_purchase_plans(sub.id)
      {:ok, payment} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "purchase", "plan_id" => pass.id, "provider" => "paypal"})
      assert %{mode: :payment, provider: "paypal"} = Fake.last_request()

      Fake.complete(payment.checkout_id)
      {:ok, paid} = Payments.sync_payment(payment.id)
      assert {:ok, %{status: "refunded"}} = Payments.refund(paid)
    end

    test "refuses accounts the user does not manage and plans of other trees", %{owner: owner, sub: sub} do
      [pro] = Payments.list_subscription_plans(sub.id)
      other = account("Other", user())
      foreign = plan("purchase", other.id)

      assert {:error, :forbidden} = Payments.checkout(user(), %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => pro.id})
      assert {:error, :plan_not_found} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "purchase", "plan_id" => foreign.id})
      assert {:error, :unknown_provider} = Payments.checkout(owner, %{"account_id" => sub.id, "plan_kind" => "subscription", "plan_id" => pro.id, "provider" => "nope"})
    end
  end
end
`;

const controller_test = (data: PaymentsAppData) => `defmodule ${data.Web}.PaymentsJSONControllerTest do
  use ${data.Web}.ConnCase, async: false

${setup(data)}
  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  test "requires sign in", %{sub: sub} do
    assert build_conn() |> get("/api/payments/plans", %{account_id: sub.id}) |> response(401)
  end

  test "lists the plans offered to an account", %{owner: owner, sub: sub} do
    %{"data" => %{"subscription_plans" => [%{"name" => "Pro Monthly"}], "purchase_plans" => [%{"name" => "Lifetime Pass"}]}} =
      owner |> api() |> get("/api/payments/plans", %{account_id: sub.id}) |> json_response(200)
  end

  test "refuses another user's account", %{sub: sub} do
    assert user() |> api() |> get("/api/payments/plans", %{account_id: sub.id}) |> response(403)
  end

  test "adds an account's own plan", %{owner: owner, master: master} do
    plan = %{name: "Team", price: "49.00", interval: "month", account_id: master.id}
    %{"data" => %{"name" => "Team"}} = owner |> api() |> post("/api/payments/plans", %{kind: "subscription", plan: plan}) |> json_response(201)
  end

  test "checkout then status after paying", %{owner: owner, sub: sub} do
    [pass] = Payments.list_purchase_plans(sub.id)
    params = %{account_id: sub.id, plan_kind: "purchase", plan_id: pass.id}

    %{"data" => %{"id" => id, "checkout_id" => checkout_id, "status" => "pending"}} =
      owner |> api() |> post("/api/payments/checkout", params) |> json_response(201)

    Fake.complete(checkout_id)
    %{"data" => %{"status" => "paid"}} = owner |> api() |> get("/api/payments/#{id}") |> json_response(200)
    %{"data" => [%{"id" => ^id}]} = owner |> api() |> get("/api/payments", %{account_id: sub.id}) |> json_response(200)
  end
end
`;

const gen_payments_tests = async (data: PaymentsAppData) =>
  Promise.all([
    generateFile({ dir: data.TestDir, filename: "payments_test.exs", content: context_test(data) }, "gen_payments_tests"),
    generateFile({ dir: data.TestDir, filename: "payments_json_controller_test.exs", content: controller_test(data) }, "gen_payments_tests"),
  ]).then((files) => files.flat());

export { gen_payments_tests };
