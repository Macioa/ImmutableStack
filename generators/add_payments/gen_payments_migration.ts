/**
 * Writes the payments migration and seeds.
 *
 * @module generators/add_payments/gen_payments_migration
 * @example
 * ```ts
 * import { gen_payments_migration } from "@/generators/add_payments/gen_payments_migration";
 * gen_payments_migration(paymentsAppData(appData));
 * ```
 */
import { existsSync, readdirSync } from "fs";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";
import { migration_timestamp } from "@/utils/migration_timestamp";

/** A rerun keeps a migration's first version, so Ecto never sees it twice */
const migrationFilename = (dir: string, baseName: string, { secondsLater = 0 } = {}) =>
  (existsSync(dir) && readdirSync(dir).find((name) => name.endsWith(baseName))) ||
  `${migration_timestamp({ secondsLater })}_${baseName}`;

const PLAN_COLUMNS = `      add :name, :string, null: false
      add :description, :text
      add :price, :decimal, precision: 12, scale: 2, null: false
      add :currency, :string, size: 3, null: false, default: "USD"
      add :coverage, :string, null: false, default: "self"
      add :active, :boolean, null: false, default: true
      add :provider_price_ids, :map, null: false, default: %{}
      add :metadata, :map, null: false, default: %{}
      add :billing_account_id, references(:billing_accounts, type: :uuid, on_delete: :delete_all)`;

/**
 * Plans go with their billing account; subscriptions, purchases and payments are billing records
 * and block deleting it
 */
const migration = ({
  AppNameCamel,
}: PaymentsAppData) => `defmodule ${AppNameCamel}.BillingRepo.Migrations.CreateBillingTables do
  use Ecto.Migration

  def change do
    create table(:billing_accounts, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :account_id, :uuid, null: false
      add :name, :string
      add :email, :string
      add :provider_customer_ids, :map, null: false, default: %{}
      add :metadata, :map, null: false, default: %{}

      timestamps(type: :utc_datetime)
    end

    create unique_index(:billing_accounts, [:account_id])

    create table(:subscription_plans, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
${PLAN_COLUMNS}
      add :interval, :string, null: false, default: "month"
      add :interval_count, :integer, null: false, default: 1
      add :trial_days, :integer, null: false, default: 0

      timestamps(type: :utc_datetime)
    end

    create index(:subscription_plans, [:billing_account_id])
    create unique_index(:subscription_plans, [:billing_account_id, :name])

    create table(:purchase_plans, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
${PLAN_COLUMNS}

      timestamps(type: :utc_datetime)
    end

    create index(:purchase_plans, [:billing_account_id])
    create unique_index(:purchase_plans, [:billing_account_id, :name])

    create table(:subscriptions, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :user_id, :uuid
      add :tenant_id, :uuid, null: false
      add :provider, :string, null: false
      add :provider_subscription_id, :string
      add :status, :string, null: false, default: "incomplete"
      add :current_period_start, :utc_datetime
      add :current_period_end, :utc_datetime
      add :cancel_at_period_end, :boolean, null: false, default: false
      add :canceled_at, :utc_datetime
      add :trial_end, :utc_datetime
      add :billing_account_id, references(:billing_accounts, type: :uuid, on_delete: :restrict), null: false
      add :plan_id, references(:subscription_plans, type: :uuid, on_delete: :restrict), null: false

      timestamps(type: :utc_datetime)
    end

    create index(:subscriptions, [:billing_account_id])
    create index(:subscriptions, [:plan_id])
    create unique_index(:subscriptions, [:provider, :provider_subscription_id])

    create table(:purchases, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :user_id, :uuid
      add :tenant_id, :uuid, null: false
      add :provider, :string, null: false
      add :status, :string, null: false, default: "pending"
      add :billing_account_id, references(:billing_accounts, type: :uuid, on_delete: :restrict), null: false
      add :plan_id, references(:purchase_plans, type: :uuid, on_delete: :restrict), null: false

      timestamps(type: :utc_datetime)
    end

    create index(:purchases, [:billing_account_id])
    create index(:purchases, [:plan_id])

    create table(:payments, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :user_id, :uuid
      add :provider, :string, null: false
      add :status, :string, null: false, default: "pending"
      add :amount, :decimal, precision: 12, scale: 2, null: false
      add :currency, :string, size: 3, null: false
      add :checkout_id, :string
      add :checkout_url, :text
      add :provider_payment_id, :string
      add :paid_at, :utc_datetime
      add :billing_account_id, references(:billing_accounts, type: :uuid, on_delete: :restrict), null: false
      add :subscription_id, references(:subscriptions, type: :uuid, on_delete: :restrict)
      add :purchase_id, references(:purchases, type: :uuid, on_delete: :restrict)

      timestamps(type: :utc_datetime)
    end

    create index(:payments, [:billing_account_id])
    create index(:payments, [:subscription_id])
    create index(:payments, [:purchase_id])
    create index(:payments, [:provider_payment_id])
    create unique_index(:payments, [:provider, :checkout_id])
  end
end
`;

/** A migration of its own, so a project that ran the first one gets these columns on a rerun */
const plan_changes_migration = ({
  AppNameCamel,
}: PaymentsAppData) => `defmodule ${AppNameCamel}.BillingRepo.Migrations.Add${AppNameCamel}ToBilling do
  use Ecto.Migration

  def change do
    alter table(:subscription_plans) do
      add :pricing, :string, null: false, default: "flat"
      add :audience, :string, null: false, default: "both"
      add :tier, :integer, null: false, default: 0
      add :limits, :map, null: false, default: %{}
    end

    alter table(:subscriptions) do
      add :quantity, :integer, null: false, default: 1
      add :replaces_id, references(:subscriptions, type: :uuid, on_delete: :nilify_all)
      add :credit_due, :decimal, precision: 12, scale: 2
      add :credit_paid_at, :utc_datetime
      add :switching_at, :utc_datetime
    end

    create index(:subscriptions, [:replaces_id])

    alter table(:payments) do
      add :kind, :string, null: false, default: "charge"
      add :provider_invoice_id, :string
      add :credit_used, :decimal, precision: 12, scale: 2, null: false, default: 0
      add :refunded_amount, :decimal, precision: 12, scale: 2, null: false, default: 0
    end

    create unique_index(:payments, [:provider, :provider_invoice_id])

    # An account keeps its newest open checkout, and none when it has a plan already
    execute(
      """
      UPDATE subscriptions SET status = 'incomplete_expired'
      WHERE status = 'incomplete' AND EXISTS (
        SELECT 1 FROM subscriptions other
        WHERE other.billing_account_id = subscriptions.billing_account_id
          AND (other.status IN ('active', 'trialing', 'past_due', 'unpaid', 'paused')
            OR (other.status = 'incomplete'
              AND (other.inserted_at > subscriptions.inserted_at
                OR (other.inserted_at = subscriptions.inserted_at AND other.id > subscriptions.id))))
      )
      """,
      "SELECT 1"
    )

    execute(
      """
      UPDATE payments SET status = 'canceled'
      WHERE status = 'pending' AND subscription_id IN (
        SELECT id FROM subscriptions WHERE status = 'incomplete_expired'
      )
      """,
      "SELECT 1"
    )

    create unique_index(:subscriptions, [:billing_account_id],
             where: "status = 'incomplete'",
             name: :subscriptions_open_checkout_index
           )

    # And its newest open purchase
    execute(
      """
      UPDATE purchases SET status = 'canceled'
      WHERE status = 'pending' AND EXISTS (
        SELECT 1 FROM purchases other
        WHERE other.billing_account_id = purchases.billing_account_id
          AND other.status = 'pending'
          AND (other.inserted_at > purchases.inserted_at
            OR (other.inserted_at = purchases.inserted_at AND other.id > purchases.id))
      )
      """,
      "SELECT 1"
    )

    execute(
      """
      UPDATE payments SET status = 'canceled'
      WHERE status = 'pending' AND purchase_id IN (
        SELECT id FROM purchases WHERE status = 'canceled'
      )
      """,
      "SELECT 1"
    )

    create unique_index(:purchases, [:billing_account_id],
             where: "status = 'pending'",
             name: :purchases_open_checkout_index
           )
  end
end
`;

const gen_payments_migration = async (data: PaymentsAppData) => {
  const { MigrationsDir: dir } = data,
    files = [
      {
        filename: migrationFilename(dir, "create_billing_tables.exs"),
        content: migration(data),
      },
      {
        filename: migrationFilename(dir, "add_plan_changes_to_billing.exs", { secondsLater: 1 }),
        content: plan_changes_migration(data),
      },
    ];
  return Promise.all(
    files.map((file) => generateFile({ dir, ...file }, "gen_payments_migration")),
  ).then((all) => all.flat());
};

/**
 * Every scenario at $0.50: plans for each coverage, a demo tree (Acme > East, West), an individual
 * and an account subscription, an individual and an account purchase, each with its payments
 */
const seeds = ({
  Web,
  Repo,
  AuthWeb,
  AuthRepo,
}: PaymentsAppData) => `defmodule ${Web}.Payments.Seeds do
  @moduledoc """
  Example billing data, at $0.50, Stripe's minimum, or $1.00. Plans are offered to every account:
  two tiers for one person and two for a group, one of them priced per member. Their limits are
  examples for the app to read, see \`${Web}.Payments.Limits\`.

  The demo user demo@example.com owns Acme, which has two subaccounts, East and West:

    * individual subscription: Individual Monthly (coverage self) on Acme East, 2 payments
    * account subscription: Team Monthly (coverage subtree) on Acme, covers East and West, 1 payment
    * individual purchase: Single Report (self) on Acme West, 1 payment
    * account purchase: Team Toolkit (subtree) on Acme, covers East and West, 1 payment

  Running it again adds only what is missing.

  ## Examples

      ${Web}.Payments.Seeds.run()
  """
  import Ecto.Query

  alias ${AuthRepo}, as: AuthRepo

  alias ${AuthWeb}.Accounts.{Account, User}

  alias ${Repo}, as: Repo

  alias ${Web}.Payments
  alias ${Web}.Payments.{Payment, Purchase, PurchasePlan, Subscription, SubscriptionPlan}

  @price Decimal.new("0.50")
  @email "demo@example.com"

  @subscription_plans [
    %{
      name: "Individual Monthly",
      description: "One account, billed monthly",
      coverage: "self",
      audience: "solo",
      tier: 1,
      limits: %{"projects" => 3}
    },
    %{
      name: "Individual Plus",
      description: "One account with more room, billed monthly",
      price: "1.00",
      coverage: "self",
      audience: "solo",
      tier: 2,
      limits: %{"projects" => 20}
    },
    %{
      name: "Team Monthly",
      description: "An account and all its subaccounts, billed monthly",
      coverage: "subtree",
      audience: "group",
      tier: 3,
      limits: %{"members" => 25, "projects" => 50}
    },
    %{
      name: "Team Per Member",
      description: "An account and all its subaccounts, billed monthly for each person",
      coverage: "subtree",
      audience: "group",
      pricing: "per_member",
      tier: 4,
      limits: %{"projects" => 200}
    }
  ]

  @purchase_plans [
    %{name: "Single Report", description: "One report for one account", coverage: "self"},
    %{name: "Team Toolkit", description: "Tools for an account and all its subaccounts", coverage: "subtree"}
  ]

  @doc "Seeds the plan catalog, a sample account tree and its subscriptions, purchases and payments"
  def run do
    plans = seed_plans()
    tree = seed_tree()

    seed_subscription(tree.east, tree.user, plans["Individual Monthly"], payments: 2)
    seed_subscription(tree.acme, tree.user, plans["Team Monthly"], payments: 1)
    seed_purchase(tree.west, tree.user, plans["Single Report"])
    seed_purchase(tree.acme, tree.user, plans["Team Toolkit"])
    :ok
  end

  @doc "Only the plans: the catalog every account is offered"
  def seed_plans do
    subscriptions = Enum.map(@subscription_plans, &plan(SubscriptionPlan, &1))
    purchases = Enum.map(@purchase_plans, &plan(PurchasePlan, &1))
    Map.new(subscriptions ++ purchases, &{&1.name, &1})
  end

  defp plan(schema, %{name: name} = attrs) do
    Repo.one(from p in schema, where: p.name == ^name and is_nil(p.billing_account_id)) ||
      schema |> struct() |> schema.changeset(Map.merge(%{price: @price, currency: "USD"}, attrs)) |> Repo.insert!()
  end

  defp seed_tree do
    user = AuthRepo.get_by(User, email: @email) || AuthRepo.insert!(%User{email: @email})
    acme = account(user, "Acme", nil)
    %{user: user, acme: acme, east: account(user, "Acme East", acme), west: account(user, "Acme West", acme)}
  end

  defp account(user, name, parent) do
    AuthRepo.get_by(Account, name: name, owner_id: user.id) ||
      AuthRepo.insert!(%Account{name: name, owner_id: user.id, parent_account_id: parent && parent.id})
  end

  defp seed_subscription(account, user, plan, payments: count) do
    billing = Payments.billing_account!(account.id)
    now = DateTime.utc_now() |> DateTime.truncate(:second)

    unless Repo.exists?(from s in Subscription, where: s.billing_account_id == ^billing.id and s.plan_id == ^plan.id) do
      subscription =
        %Subscription{}
        |> Subscription.changeset(%{
          billing_account_id: billing.id,
          plan_id: plan.id,
          user_id: user.id,
          tenant_id: Payments.tenant(account.id),
          provider: "fake",
          provider_subscription_id: "seed_sub_" <> Ecto.UUID.generate(),
          status: "active",
          current_period_start: now,
          current_period_end: DateTime.add(now, 30, :day)
        })
        |> Repo.insert!()

      Enum.each(1..count, fn months_ago ->
        payment!(billing, user, %{subscription_id: subscription.id}, DateTime.add(now, -30 * (months_ago - 1), :day))
      end)
    end
  end

  defp seed_purchase(account, user, plan) do
    billing = Payments.billing_account!(account.id)

    unless Repo.exists?(from p in Purchase, where: p.billing_account_id == ^billing.id and p.plan_id == ^plan.id) do
      purchase =
        %Purchase{}
        |> Purchase.changeset(%{
          billing_account_id: billing.id,
          plan_id: plan.id,
          user_id: user.id,
          tenant_id: Payments.tenant(account.id),
          provider: "fake",
          status: "paid"
        })
        |> Repo.insert!()

      payment!(billing, user, %{purchase_id: purchase.id}, DateTime.utc_now() |> DateTime.truncate(:second))
    end
  end

  defp payment!(billing, user, owner, paid_at) do
    %Payment{}
    |> Payment.changeset(
      Map.merge(owner, %{
        billing_account_id: billing.id,
        user_id: user.id,
        provider: "fake",
        status: "paid",
        amount: @price,
        currency: "USD",
        provider_payment_id: "seed_pi_" <> Ecto.UUID.generate(),
        paid_at: paid_at
      })
    )
    |> Repo.insert!()
  end
end
`;

const gen_payments_seeds = async (data: PaymentsAppData) =>
  generateFile(
    { dir: data.PaymentsDir, filename: "seeds.ex", content: seeds(data) },
    "gen_payments_seeds",
  );

export { gen_payments_migration, gen_payments_seeds };
