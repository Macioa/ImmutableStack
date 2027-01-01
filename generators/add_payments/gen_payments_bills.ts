/**
 * Writes a subscription's bills and refunds, and the ids its provider knows plans and buyers by.
 *
 * @module generators/add_payments/gen_payments_bills
 * @example
 * ```ts
 * import { gen_payments_bills } from "@/generators/add_payments/gen_payments_bills";
 * gen_payments_bills(paymentsAppData(appData));
 * ```
 */
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const bills = ({ Web, Repo }: PaymentsAppData) => `defmodule ${Web}.Payments.Bills do
  @moduledoc """
  A subscription's bills, kept as payments: its first charge, renewals, plan switches and credits.
  Also what a buyer gets back for time they paid for and did not use.

  ## Examples

      {:ok, subscription} = ${Web}.Payments.Bills.sync(subscription)
      ${Web}.Payments.Bills.unused(subscription)

  The checkout's payment becomes the first bill. A payment refunded here stays refunded, as a
  provider's bill still reads as paid.
  """
  import Ecto.Query

  alias ${Web}.Payments.{Gateway, Payment, Subscription}

  alias ${Repo}, as: Repo

  @refunded ~w(partially_refunded refunded)
  @currencies_without_cents ~w(CLP HUF JPY KRW TWD VND)

  @doc "Reads the subscription's bills from its provider and stores each one as a payment"
  def sync(%Subscription{} = subscription) do
    with {:ok, bills} <- read(subscription) do
      :ok = keep(subscription, bills)
      {:ok, subscription}
    end
  end

  @doc "The subscription's bills as its provider lists them"
  def read(%Subscription{provider: provider, provider_subscription_id: id, tenant_id: tenant}),
    do: Gateway.list_bills(provider, id, tenant)

  @doc "Stores bills read from the provider, oldest first, each as a payment"
  def keep(%Subscription{} = subscription, bills) do
    bills
    |> Enum.reverse()
    |> Enum.sort_by(& &1.billed_at, DateTime)
    |> Enum.each(&store(subscription, &1))
  end

  defp store(subscription, bill) do
    payment = known(subscription, bill) || unbilled_checkout(subscription)

    case {payment, Decimal.equal?(bill.total, 0)} do
      {nil, true} -> :nothing_billed
      {nil, false} -> insert(subscription, bill)
      {payment, _zero?} -> payment |> Payment.changeset(attrs(payment, bill)) |> Repo.update!()
    end
  end

  defp known(%{provider: provider}, %{id: id}),
    do: Repo.get_by(Payment, provider: provider, provider_invoice_id: id)

  defp unbilled_checkout(%{id: id}) do
    Repo.one(
      from p in Payment,
        where: p.subscription_id == ^id and is_nil(p.provider_invoice_id),
        where: not is_nil(p.checkout_id),
        order_by: p.inserted_at,
        limit: 1
    )
  end

  defp insert(subscription, bill) do
    payment = %Payment{
      subscription_id: subscription.id,
      billing_account_id: subscription.billing_account_id,
      user_id: subscription.user_id,
      provider: subscription.provider
    }

    payment |> Payment.changeset(attrs(payment, bill)) |> Repo.insert!(on_conflict: :nothing)
  end

  defp attrs(payment, bill) do
    %{
      provider_invoice_id: bill.id,
      provider_payment_id: bill.payment_id || payment.provider_payment_id,
      kind: if(Decimal.negative?(bill.total), do: "credit", else: "charge"),
      amount: amount(bill),
      credit_used: bill[:credit_used] || 0,
      currency: bill.currency,
      status: if(payment.status in @refunded, do: payment.status, else: bill.status),
      checkout_url: bill[:url] || payment.checkout_url,
      paid_at: payment.paid_at || if(bill.status == "paid", do: bill.billed_at)
    }
  end

  defp amount(%{status: "paid", amount_paid: paid, total: total}),
    do: if(Decimal.negative?(total), do: Decimal.abs(total), else: paid)

  defp amount(%{total: total}), do: Decimal.abs(total)

  @doc "The newest charge the buyer paid, or nil"
  def last_charge(%Subscription{} = subscription) do
    subscription
    |> settled_bills()
    |> where([p], p.kind == "charge" and p.amount > 0)
    |> Repo.one()
  end

  @doc """
  The bill of the period that runs now, or nil. After a switch it may be a credit, or a charge the
  buyer's credit paid; the charge before it has given its unused time away already
  """
  def current(%Subscription{} = subscription), do: subscription |> settled_bills() |> Repo.one()

  defp settled_bills(%{id: id}) do
    from(p in Payment,
      where: p.subscription_id == ^id and p.status in ^["paid" | @refunded],
      order_by: [desc: p.paid_at, desc: p.inserted_at],
      limit: 1
    )
  end

  @doc "Reads what was given back of the last charge, also in the provider's dashboard"
  def sync_refund(%Subscription{} = subscription) do
    case last_charge(subscription) do
      nil -> {:ok, nil}
      payment -> sync_refund(payment, subscription.tenant_id)
    end
  end

  @doc "Reads what was given back of a payment"
  def sync_refund(%Payment{kind: "charge", provider_payment_id: id} = payment, tenant)
      when is_binary(id) and payment.status in ["paid" | @refunded] do
    with true <- payment.provider in Gateway.providers() || {:ok, payment},
         {:ok, refunded} <- Gateway.refunded_amount(payment.provider, id, tenant),
         do: refunded_in_all(payment, refunded)
  end

  def sync_refund(%Payment{} = payment, _tenant), do: {:ok, payment}

  @doc """
  What the buyer paid for the part of the period still to come; nothing during a trial, or while
  its bill is not paid. :with_credit counts what their credit paid of the bill too: giving the
  charge back leaves that with the plan
  """
  def unused(subscription, counted \\\\ :charged)

  def unused(%Subscription{status: status}, _counted)
      when status in ~w(trialing past_due unpaid paused),
      do: Decimal.new(0)

  def unused(%Subscription{} = subscription, counted) do
    %{current_period_start: start, current_period_end: ends} = subscription

    with %DateTime{} <- start,
         %DateTime{} <- ends,
         left when left > 0 <- DateTime.diff(ends, DateTime.utc_now()),
         %Payment{} = payment <- current(subscription) do
      payment
      |> kept()
      |> Decimal.add(credit(counted, payment, subscription))
      |> Decimal.mult(left)
      |> Decimal.div(DateTime.diff(ends, start))
      |> Decimal.round(decimals(payment.currency), :down)
    else
      _nothing_left -> Decimal.new(0)
    end
  end

  @doc "All the buyer paid last time and has not got back"
  def paid(%Subscription{} = subscription) do
    case current(subscription) do
      nil -> Decimal.new(0)
      payment -> kept(payment)
    end
  end

  # A renewal's bill also evens out members who came and went, so it counts up to the plan's price
  defp credit(:with_credit, %{kind: "charge", amount: amount, credit_used: used}, subscription) do
    %{plan: plan, quantity: quantity} = Repo.preload(subscription, :plan)

    plan.price
    |> Decimal.mult(quantity)
    |> Decimal.sub(amount)
    |> Decimal.min(used)
    |> Decimal.max(0)
  end

  defp credit(_counted, _payment, _subscription), do: Decimal.new(0)

  defp kept(%Payment{kind: "credit"}), do: Decimal.new(0)

  defp kept(%Payment{amount: amount, refunded_amount: refunded}), do: Decimal.sub(amount, refunded)

  defp decimals(currency) when currency in @currencies_without_cents, do: 0
  defp decimals(_currency), do: 2

  @doc """
  Pays back what a closed subscription still owes its buyer. Safe to call again: the provider pays
  a reference once, and only one caller records it.
  """
  def pay_back(%Subscription{credit_paid_at: nil, credit_due: %Decimal{} = due} = subscription) do
    if Decimal.positive?(due), do: pay_back(subscription, due), else: {:ok, subscription}
  end

  def pay_back(%Subscription{} = subscription), do: {:ok, subscription}

  defp pay_back(%{provider: provider, tenant_id: tenant, id: id} = subscription, due) do
    with %Payment{provider_payment_id: paid_as} = payment when is_binary(paid_as) <-
           last_charge(subscription) || {:error, :bill_not_listed_yet},
         part = %{amount: due, currency: payment.currency, reference: "credit-" <> id},
         :ok <- Gateway.refund_bill(provider, paid_as, tenant, part) do
      record_pay_back(subscription, payment, given_back(subscription, payment, due))
      {:ok, Repo.get!(Subscription, id)}
    else
      %Payment{} -> {:error, :bill_not_listed_yet}
      error -> error
    end
  end

  # A webhook may have noted the refund already, so a provider that knows its total is believed
  defp given_back(%{provider: provider, tenant_id: tenant}, payment, due) do
    with {:ok, total} <- Gateway.refunded_amount(provider, payment.provider_payment_id, tenant),
         true <- Decimal.positive?(total) do
      total
    else
      _unknown -> Decimal.add(payment.refunded_amount, due)
    end
  end

  defp record_pay_back(%{id: id}, payment, total) do
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    unpaid = from s in Subscription, where: s.id == ^id and is_nil(s.credit_paid_at)

    case Repo.update_all(unpaid, set: [credit_paid_at: now]) do
      {1, _} -> Payment |> Repo.get!(payment.id) |> refunded_in_all(total)
      {0, _} -> :recorded_already
    end
  end

  @doc "Records that part of a payment, or all that is left of it, was given back"
  def refunded(%Payment{} = payment, amount),
    do: refunded_in_all(payment, Decimal.add(payment.refunded_amount, amount))

  @doc "Records how much of a payment was given back in all, when that is more than is known here"
  def refunded_in_all(%Payment{} = payment, total) do
    if Decimal.gt?(total, payment.refunded_amount) do
      status = if Decimal.lt?(total, payment.amount), do: "partially_refunded", else: "refunded"
      payment |> Payment.changeset(%{refunded_amount: total, status: status}) |> Repo.update()
    else
      {:ok, payment}
    end
  end
end
`;

const provider_ids = ({ Web, Repo }: PaymentsAppData) => `defmodule ${Web}.Payments.ProviderIds do
  @moduledoc """
  The provider's own ids for our plans and billing accounts, kept once per provider account (see
  \`${Web}.Payments.Keys.provider_account/2\`). A plan's price is made at the provider when it is
  first sold. A returning buyer stays the same customer, so credit left over is not lost.

  ## Examples

      {:ok, price_id} = ${Web}.Payments.ProviderIds.price(plan, "stripe", tenant)
  """
  alias ${Web}.Payments.{BillingAccount, Gateway, Keys, SubscriptionPlan}

  alias ${Repo}, as: Repo

  @doc "The provider's price id for a plan, made on first use; nil when it keeps no prices"
  def price(%SubscriptionPlan{} = plan, provider, tenant) do
    case plan.provider_price_ids[Keys.provider_account(provider, tenant)] do
      nil -> make_price(plan, provider, tenant)
      id -> {:ok, id}
    end
  end

  defp make_price(plan, provider, tenant) do
    with {:ok, id} when is_binary(id) <- Gateway.ensure_price(provider, plan, tenant),
         ids = Map.put(plan.provider_price_ids, Keys.provider_account(provider, tenant), id),
         {:ok, _plan} <-
           plan |> SubscriptionPlan.changeset(%{provider_price_ids: ids}) |> Repo.update() do
      {:ok, id}
    end
  end

  @doc "The id of the plan a provider's price sells: the given one unless another plan has that price"
  def plan_id(%SubscriptionPlan{} = plan, price_id) do
    if is_nil(price_id) or sells?(plan, price_id),
      do: plan.id,
      else: SubscriptionPlan |> Repo.all() |> Enum.find(plan, &sells?(&1, price_id)) |> Map.get(:id)
  end

  defp sells?(plan, price_id), do: price_id in Map.values(plan.provider_price_ids)

  @doc "The provider's customer id for a billing account, or nil before its first subscription"
  def customer(%BillingAccount{provider_customer_ids: ids}, provider, tenant),
    do: ids[Keys.provider_account(provider, tenant)]

  @doc "Keeps the provider's customer id a subscription came back with"
  def keep_customer(billing_account_id, provider, tenant, id) when is_binary(id) do
    billing = Repo.get!(BillingAccount, billing_account_id)
    ids = Map.put(billing.provider_customer_ids, Keys.provider_account(provider, tenant), id)
    billing |> BillingAccount.changeset(%{provider_customer_ids: ids}) |> Repo.update()
  end

  def keep_customer(_billing_account_id, _provider, _tenant, _no_id), do: :ok
end
`;

const gen_payments_bills = async (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data,
    files: [string, (d: PaymentsAppData) => string][] = [
      ["bills.ex", bills],
      ["provider_ids.ex", provider_ids],
    ];
  return Promise.all(
    files.map(([filename, content]) =>
      generateFile({ dir, filename, content: content(data) }, "gen_payments_bills"),
    ),
  ).then((all) => all.flat());
};

export { gen_payments_bills };
