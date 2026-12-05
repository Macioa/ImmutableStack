import { existsSync, readdirSync } from "fs";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const BASE_NAME = "create_payments_tables.exs";

const version = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14);

// A rerun keeps the migration's first version, so Ecto never sees it twice
const migrationFilename = (dir: string) =>
  (existsSync(dir) && readdirSync(dir).find((name) => name.endsWith(BASE_NAME))) || `${version()}_${BASE_NAME}`;

const migration = ({ AppNameCamel }: PaymentsAppData) => `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreatePaymentsTables do
  use Ecto.Migration

  def change do
    create table(:subscription_plans, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :name, :string, null: false
      add :description, :text
      add :price, :decimal, precision: 12, scale: 2, null: false
      add :currency, :string, size: 3, null: false, default: "USD"
      add :interval, :string, null: false, default: "month"
      add :interval_count, :integer, null: false, default: 1
      add :trial_days, :integer, null: false, default: 0
      add :active, :boolean, null: false, default: true
      add :metadata, :map, null: false, default: %{}
      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all)

      timestamps(type: :utc_datetime)
    end

    create index(:subscription_plans, [:account_id])
    create unique_index(:subscription_plans, [:account_id, :name])

    create table(:purchase_plans, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :name, :string, null: false
      add :description, :text
      add :price, :decimal, precision: 12, scale: 2, null: false
      add :currency, :string, size: 3, null: false, default: "USD"
      add :active, :boolean, null: false, default: true
      add :metadata, :map, null: false, default: %{}
      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all)

      timestamps(type: :utc_datetime)
    end

    create index(:purchase_plans, [:account_id])
    create unique_index(:purchase_plans, [:account_id, :name])

    create table(:payments, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false
      add :plan_kind, :string, null: false
      add :plan_id, :uuid, null: false
      add :provider, :string, null: false
      add :status, :string, null: false, default: "pending"
      add :amount, :decimal, precision: 12, scale: 2, null: false
      add :currency, :string, size: 3, null: false
      add :checkout_id, :string
      add :checkout_url, :text
      add :provider_payment_id, :string
      add :provider_subscription_id, :string
      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all), null: false
      add :user_id, references(:users, type: :uuid, on_delete: :nilify_all)

      timestamps(type: :utc_datetime)
    end

    create index(:payments, [:account_id])
    create index(:payments, [:user_id])
    create unique_index(:payments, [:provider, :checkout_id])
    create index(:payments, [:provider_payment_id])
    create index(:payments, [:provider_subscription_id])
  end
end
`;

const gen_payments_migration = async (data: PaymentsAppData) =>
  generateFile(
    { dir: data.MigrationsDir, filename: migrationFilename(data.MigrationsDir), content: migration(data) },
    "gen_payments_migration"
  );

// Plans with no account are offered to every account; the seeds add one of each, once
const seeds = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.Seeds do
  @moduledoc "Sample plans: one subscription and one purchase, offered to every account"
  alias ${Web}.Payments
  alias ${Web}.Payments.{PurchasePlan, SubscriptionPlan}

  @subscription %{
    "name" => "Pro Monthly",
    "description" => "Everything in the app, billed every month",
    "price" => "20.00",
    "currency" => "USD",
    "interval" => "month",
    "interval_count" => 1,
    "trial_days" => 14
  }

  @purchase %{
    "name" => "Lifetime Pass",
    "description" => "Pay once, keep access",
    "price" => "199.00",
    "currency" => "USD"
  }

  def run(repo) do
    seed(repo, SubscriptionPlan, @subscription, &Payments.create_subscription_plan/1)
    seed(repo, PurchasePlan, @purchase, &Payments.create_purchase_plan/1)
  end

  defp seed(repo, schema, %{"name" => name} = attrs, create) do
    import Ecto.Query
    exists? = repo.exists?(from p in schema, where: p.name == ^name and is_nil(p.account_id))
    unless exists?, do: {:ok, _plan} = create.(attrs)
  end
end
`;

const gen_payments_seeds = async (data: PaymentsAppData) =>
  generateFile({ dir: data.PaymentsDir, filename: "seeds.ex", content: seeds(data) }, "gen_payments_seeds");

export { gen_payments_migration, gen_payments_seeds };
