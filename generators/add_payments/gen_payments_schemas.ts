import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const INTERVALS = `~w(day week month year)`;

const subscription_plan = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.SubscriptionPlan do
  @moduledoc """
  A recurring plan. account_id nil is a plan every account can buy; an account's own plan is offered
  to it and to all of its subaccounts.
  """
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  @intervals ${INTERVALS}

  schema "subscription_plans" do
    field :name, :string
    field :description, :string
    field :price, :decimal
    field :currency, :string, default: "USD"
    field :interval, :string, default: "month"
    field :interval_count, :integer, default: 1
    field :trial_days, :integer, default: 0
    field :active, :boolean, default: true
    field :metadata, :map, default: %{}
    belongs_to :account, ${Web}.Accounts.Account

    timestamps(type: :utc_datetime)
  end

  def intervals, do: @intervals

  def changeset(plan, attrs) do
    plan
    |> cast(attrs, [:name, :description, :price, :currency, :interval, :interval_count, :trial_days, :active, :metadata, :account_id])
    |> validate_required([:name, :price, :currency, :interval])
    |> validate_number(:price, greater_than: 0)
    |> validate_number(:interval_count, greater_than: 0)
    |> validate_number(:trial_days, greater_than_or_equal_to: 0)
    |> validate_inclusion(:interval, @intervals)
    |> validate_length(:currency, is: 3)
    |> update_change(:currency, &String.upcase/1)
    |> assoc_constraint(:account)
    |> unique_constraint([:account_id, :name])
  end
end
`;

const purchase_plan = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.PurchasePlan do
  @moduledoc """
  A one-time purchase. account_id nil is offered to every account; an account's own plan is offered
  to it and to all of its subaccounts.
  """
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  schema "purchase_plans" do
    field :name, :string
    field :description, :string
    field :price, :decimal
    field :currency, :string, default: "USD"
    field :active, :boolean, default: true
    field :metadata, :map, default: %{}
    belongs_to :account, ${Web}.Accounts.Account

    timestamps(type: :utc_datetime)
  end

  def changeset(plan, attrs) do
    plan
    |> cast(attrs, [:name, :description, :price, :currency, :active, :metadata, :account_id])
    |> validate_required([:name, :price, :currency])
    |> validate_number(:price, greater_than: 0)
    |> validate_length(:currency, is: 3)
    |> update_change(:currency, &String.upcase/1)
    |> assoc_constraint(:account)
    |> unique_constraint([:account_id, :name])
  end
end
`;

const payment = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.Payment do
  @moduledoc """
  One checkout for a plan, made by a user for an account. Its id is the reference the provider
  echoes back, so a webhook finds the order it paid.
  """
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  @kinds ~w(subscription purchase)
  @statuses ~w(pending paid failed refunded canceled)

  schema "payments" do
    field :plan_kind, :string
    field :plan_id, :binary_id
    field :provider, :string
    field :status, :string, default: "pending"
    field :amount, :decimal
    field :currency, :string
    field :checkout_id, :string
    field :checkout_url, :string
    field :provider_payment_id, :string
    field :provider_subscription_id, :string
    belongs_to :account, ${Web}.Accounts.Account
    belongs_to :user, ${Web}.Accounts.User

    timestamps(type: :utc_datetime)
  end

  def kinds, do: @kinds
  def statuses, do: @statuses

  def create_changeset(payment, attrs) do
    payment
    |> cast(attrs, [:plan_kind, :plan_id, :provider, :amount, :currency, :account_id, :user_id])
    |> validate_required([:plan_kind, :plan_id, :provider, :amount, :currency, :account_id, :user_id])
    |> validate_inclusion(:plan_kind, @kinds)
    |> assoc_constraint(:account)
    |> assoc_constraint(:user)
  end

  def provider_changeset(payment, attrs) do
    payment
    |> cast(attrs, [:status, :checkout_id, :checkout_url, :provider_payment_id, :provider_subscription_id])
    |> validate_inclusion(:status, @statuses)
  end
end
`;

const gen_payments_schemas = async (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data;
  return Promise.all([
    generateFile({ dir, filename: "subscription_plan.ex", content: subscription_plan(data) }, "gen_payments_schemas"),
    generateFile({ dir, filename: "purchase_plan.ex", content: purchase_plan(data) }, "gen_payments_schemas"),
    generateFile({ dir, filename: "payment.ex", content: payment(data) }, "gen_payments_schemas"),
  ]).then((files) => files.flat());
};

export { gen_payments_schemas };
