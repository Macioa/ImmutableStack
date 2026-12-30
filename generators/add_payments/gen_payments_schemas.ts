/**
 * Writes the payments Ecto schemas: billing account, plans, subscriptions, purchases and payments.
 *
 * @module generators/add_payments/gen_payments_schemas
 * @example
 * ```ts
 * import { gen_payments_schemas } from "@/generators/add_payments/gen_payments_schemas";
 * gen_payments_schemas(paymentsAppData(appData));
 * ```
 */
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

/** Statuses follow mishka_pay's MishkaPay.Subscription and MishkaPay.Payment */
const SUBSCRIPTION_STATUSES =
  "~w(incomplete incomplete_expired trialing active past_due unpaid paused canceled)";
const PURCHASE_STATUSES = "~w(pending paid refunded canceled)";
const PAYMENT_STATUSES =
  "~w(pending requires_action authorized paid partially_refunded refunded failed canceled)";

const header = (Web: string, name: string, doc: string) => `defmodule ${Web}.Payments.${name} do
  @moduledoc """
  ${doc}

  ## Examples

      ${Web}.Payments.${name}.changeset(%${Web}.Payments.${name}{}, attrs)

  A payment pays for exactly one subscription or one purchase.
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${Web}.Payments

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id
`;

const billing_account = ({ Web }: PaymentsAppData) => `${header(
  Web,
  "BillingAccount",
  "Billing for one auth account: its provider customer ids. account_id is the auth account's id;\n  the account tree is read from auth when needed, never copied here.",
)}
  schema "billing_accounts" do
    field :account_id, :binary_id
    field :name, :string
    field :email, :string
    field :provider_customer_ids, :map, default: %{}
    field :metadata, :map, default: %{}
    has_many :subscription_plans, Payments.SubscriptionPlan
    has_many :purchase_plans, Payments.PurchasePlan
    has_many :subscriptions, Payments.Subscription
    has_many :purchases, Payments.Purchase
    has_many :payments, Payments.Payment

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates a billing account; one per auth account"
  def changeset(billing_account, attrs) do
    billing_account
    |> cast(attrs, [:account_id, :name, :email, :provider_customer_ids, :metadata])
    |> validate_required([:account_id])
    |> unique_constraint(:account_id)
  end
end
`;

/** Plans: billing_account_id nil is offered to every account. coverage "subtree" reaches subaccounts */
const plan = (
  Web: string,
  name: string,
  table: string,
  doc: string,
  extra: { attributes: string; fields: string; cast: string; validate: string; helpers: string },
) => `${header(Web, name, doc)}
  @coverages ~w(self subtree)
${extra.attributes}
  schema "${table}" do
    field :name, :string
    field :description, :string
    field :price, :decimal
    field :currency, :string, default: "USD"
${extra.fields}    field :coverage, :string, default: "self"
    field :active, :boolean, default: true
    field :provider_price_ids, :map, default: %{}
    field :metadata, :map, default: %{}
    belongs_to :billing_account, Payments.BillingAccount

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates a plan: positive price, 3-letter currency, self or subtree coverage"
  def changeset(plan, attrs) do
    plan
    |> cast(attrs, [:name, :description, :price, :currency, :coverage, :active, :provider_price_ids, :metadata, :billing_account_id${extra.cast}])
    |> validate_required([:name, :price, :currency, :coverage])
    |> validate_number(:price, greater_than: 0)
    |> validate_inclusion(:coverage, @coverages)
    |> validate_length(:currency, is: 3)
    |> update_change(:currency, &String.upcase/1)
${extra.validate}    |> assoc_constraint(:billing_account)
    |> unique_constraint([:billing_account_id, :name])
  end
${extra.helpers}end
`;

/** Providers never change a price once made, so a plan's billing terms stay as they were sold */
const SUBSCRIPTION_PLAN_RULES = `
  defp member_limit(:limits, %{"members" => count}) when not is_integer(count) or count < 1,
    do: [limits: "members must be a whole number above 0"]

  defp member_limit(:limits, _limits), do: []

  defp keep_billing_terms(%{data: %{id: nil}} = changeset), do: changeset

  defp keep_billing_terms(changeset),
    do: Enum.reduce(@billing_terms, changeset, &keep_billing_term/2)

  defp keep_billing_term(field, changeset),
    do: validate_change(changeset, field, fn _field, _value -> [{field, "cannot change: add a new plan"}] end)
`;

const subscription_plan = ({ Web }: PaymentsAppData) =>
  plan(
    Web,
    "SubscriptionPlan",
    "subscription_plans",
    `A recurring plan. coverage "self" covers the subscribing account, "subtree" its subaccounts too.\n\n  pricing "flat" charges the price once a period; "per_member" charges it for each person the plan\n  covers. tier orders plans from low to high. audience (solo, group or both) is for the app to\n  show. limits is what the plan allows, see \`${Web}.Payments.Limits\`. A saved plan's price\n  stays: a new price is a new plan.`,
    {
      attributes: `  @pricings ~w(flat per_member)\n  @audiences ~w(solo group both)\n  @billing_terms ~w(price currency interval interval_count pricing)a\n`,
      fields: `    field :interval, :string, default: "month"\n    field :interval_count, :integer, default: 1\n    field :trial_days, :integer, default: 0\n    field :pricing, :string, default: "flat"\n    field :audience, :string, default: "both"\n    field :tier, :integer, default: 0\n    field :limits, :map, default: %{}\n`,
      cast: ", :interval, :interval_count, :trial_days, :pricing, :audience, :tier, :limits",
      validate: `    |> validate_inclusion(:interval, ~w(day week month year))\n    |> validate_number(:interval_count, greater_than: 0)\n    |> validate_number(:trial_days, greater_than_or_equal_to: 0)\n    |> validate_inclusion(:pricing, @pricings)\n    |> validate_inclusion(:audience, @audiences)\n    |> validate_change(:limits, &member_limit/2)\n    |> keep_billing_terms()\n`,
      helpers: SUBSCRIPTION_PLAN_RULES,
    },
  );

const purchase_plan = ({ Web }: PaymentsAppData) =>
  plan(
    Web,
    "PurchasePlan",
    "purchase_plans",
    'A one-time purchase. coverage "self" covers the buying account, "subtree" its subaccounts too.',
    {
      attributes: "",
      fields: "",
      cast: "",
      validate: "",
      helpers: "",
    },
  );

/** What an account subscribes to; its fields follow MishkaPay.Subscription */
const subscription = ({ Web }: PaymentsAppData) => `${header(
  Web,
  "Subscription",
  "An account's subscription to a plan. Status and periods are what the provider last answered\n  (MishkaPay.Subscription); user_id is the auth user who subscribed.\n\n  quantity is how many members it is billed for. replaces is the subscription it took over from\n  at a provider that cannot switch plans; that one's credit_due is what its buyer gets back, and\n  credit_paid_at when they did. switching_at is set while a switch of its plan is being made.\n\n  An account has one incomplete subscription at most: the one whose checkout is open. SQLite names\n  that rule by its column and Postgres by its index, so the changeset knows both names.",
)}
  @statuses ${SUBSCRIPTION_STATUSES}

  schema "subscriptions" do
    field :user_id, :binary_id
    field :tenant_id, :binary_id
    field :provider, :string
    field :provider_subscription_id, :string
    field :status, :string, default: "incomplete"
    field :current_period_start, :utc_datetime
    field :current_period_end, :utc_datetime
    field :cancel_at_period_end, :boolean, default: false
    field :canceled_at, :utc_datetime
    field :trial_end, :utc_datetime
    field :quantity, :integer, default: 1
    field :credit_due, :decimal
    field :credit_paid_at, :utc_datetime
    field :switching_at, :utc_datetime
    belongs_to :replaces, Payments.Subscription
    belongs_to :billing_account, Payments.BillingAccount
    belongs_to :plan, Payments.SubscriptionPlan
    has_many :payments, Payments.Payment

    timestamps(type: :utc_datetime)
  end

  @doc "The statuses a subscription can have"
  def statuses, do: @statuses

  @doc "Casts and validates a subscription for a billing account and plan"
  def changeset(subscription, attrs) do
    subscription
    |> cast(attrs, [:user_id, :tenant_id, :provider, :provider_subscription_id, :status, :current_period_start, :current_period_end, :cancel_at_period_end, :canceled_at, :trial_end, :quantity, :credit_due, :credit_paid_at, :replaces_id, :billing_account_id, :plan_id])
    |> validate_required([:tenant_id, :provider, :status, :billing_account_id, :plan_id])
    |> validate_inclusion(:status, @statuses)
    |> validate_number(:quantity, greater_than: 0)
    |> unique_constraint(:billing_account_id)
    |> unique_constraint(:billing_account_id, name: :subscriptions_open_checkout_index)
    |> assoc_constraint(:billing_account)
    |> assoc_constraint(:plan)
  end
end
`;

const purchase = ({
  Web,
}: PaymentsAppData) => `${header(Web, "Purchase", "What an account bought once. Refunding all of its payment refunds the purchase. An account has one\n  pending purchase at most: the one whose checkout is open.")}
  @statuses ${PURCHASE_STATUSES}

  schema "purchases" do
    field :user_id, :binary_id
    field :tenant_id, :binary_id
    field :provider, :string
    field :status, :string, default: "pending"
    belongs_to :billing_account, Payments.BillingAccount
    belongs_to :plan, Payments.PurchasePlan
    has_many :payments, Payments.Payment

    timestamps(type: :utc_datetime)
  end

  @doc "The statuses a purchase can have"
  def statuses, do: @statuses

  @doc "Casts and validates a purchase for a billing account and plan"
  def changeset(purchase, attrs) do
    purchase
    |> cast(attrs, [:user_id, :tenant_id, :provider, :status, :billing_account_id, :plan_id])
    |> validate_required([:tenant_id, :provider, :status, :billing_account_id, :plan_id])
    |> validate_inclusion(:status, @statuses)
    |> unique_constraint(:billing_account_id)
    |> unique_constraint(:billing_account_id, name: :purchases_open_checkout_index)
    |> assoc_constraint(:billing_account)
    |> assoc_constraint(:plan)
  end
end
`;

/** Money in or out, for a subscription or a purchase; its fields follow MishkaPay.Payment */
const payment = ({ Web }: PaymentsAppData) => `${header(
  Web,
  "Payment",
  "One charge or credit through a provider, for a subscription or a purchase. Its id is the\n  reference the provider echoes back.\n\n  A subscription has one for each bill (provider_invoice_id). A credit is a bill in the buyer's\n  favor, taken off later bills. credit_used is what the buyer's credit paid of a bill, next to its\n  amount, and refunded_amount how much of a charge was given back.",
)}
  @statuses ${PAYMENT_STATUSES}
  @kinds ~w(charge credit)

  schema "payments" do
    field :user_id, :binary_id
    field :provider, :string
    field :status, :string, default: "pending"
    field :kind, :string, default: "charge"
    field :amount, :decimal
    field :credit_used, :decimal, default: Decimal.new(0)
    field :refunded_amount, :decimal, default: Decimal.new(0)
    field :currency, :string
    field :checkout_id, :string
    field :checkout_url, :string
    field :provider_payment_id, :string
    field :provider_invoice_id, :string
    field :paid_at, :utc_datetime
    belongs_to :billing_account, Payments.BillingAccount
    belongs_to :subscription, Payments.Subscription
    belongs_to :purchase, Payments.Purchase

    timestamps(type: :utc_datetime)
  end

  @doc "The statuses a payment can have"
  def statuses, do: @statuses

  @doc "Casts and validates a payment; it pays for exactly one subscription or one purchase"
  def changeset(payment, attrs) do
    payment
    |> cast(attrs, [:user_id, :provider, :status, :kind, :amount, :credit_used, :refunded_amount, :currency, :checkout_id, :checkout_url, :provider_payment_id, :provider_invoice_id, :paid_at, :billing_account_id, :subscription_id, :purchase_id])
    |> validate_required([:provider, :status, :amount, :currency, :billing_account_id])
    |> validate_inclusion(:status, @statuses)
    |> validate_inclusion(:kind, @kinds)
    |> validate_one_owner()
    |> assoc_constraint(:billing_account)
    |> assoc_constraint(:subscription)
    |> assoc_constraint(:purchase)
    |> unique_constraint([:provider, :provider_invoice_id])
  end

  defp validate_one_owner(changeset) do
    case {get_field(changeset, :subscription_id), get_field(changeset, :purchase_id)} do
      {nil, nil} -> add_error(changeset, :subscription_id, "or purchase_id is required")
      {sub, purchase} when is_binary(sub) and is_binary(purchase) -> add_error(changeset, :purchase_id, "cannot be set with subscription_id")
      _one -> changeset
    end
  end
end
`;

const gen_payments_schemas = async (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data,
    files: [string, (d: PaymentsAppData) => string][] = [
      ["billing_account.ex", billing_account],
      ["subscription_plan.ex", subscription_plan],
      ["purchase_plan.ex", purchase_plan],
      ["subscription.ex", subscription],
      ["purchase.ex", purchase],
      ["payment.ex", payment],
    ];
  return Promise.all(
    files.map(([filename, content]) =>
      generateFile({ dir, filename, content: content(data) }, "gen_payments_schemas"),
    ),
  ).then((all) => all.flat());
};

export { gen_payments_schemas };
