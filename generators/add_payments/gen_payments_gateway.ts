/**
 * Writes the payments gateway behaviour, its MishkaPay and Fake gateways, keys and webhook listener.
 *
 * @module generators/add_payments/gen_payments_gateway
 * @example
 * ```ts
 * import { gen_payments_gateway } from "@/generators/add_payments/gen_payments_gateway";
 * gen_payments_gateway(paymentsAppData(appData));
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

/**
 * The app talks to one Gateway behaviour; Mishka Pay (Stripe, PayPal) is the default adapter.
 * Another processor is a module with these callbacks, set with config :<billing_app>, :payments_gateway
 */
const gateway = ({ Web, BillingApp }: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway do
  @moduledoc """
  The payment processor billing calls. The default adapter is \`${Web}.Payments.Gateway.MishkaPay\`
  (Stripe and PayPal through mishka_pay). Write another module with these callbacks and set it:

      config :${BillingApp}, :payments_gateway, MyAdapter

  Answers follow mishka_pay's structs: statuses are strings of MishkaPay.Payment's and
  MishkaPay.Subscription's statuses.

  ## Examples

      ${Web}.Payments.Gateway.providers()
      ${Web}.Payments.Gateway.refund("stripe", payment_id, tenant)
  """

  @typedoc "What a checkout sells: built by ${Web}.Payments from a plan and a payment row"
  @type checkout_request :: %{
          provider: String.t(),
          tenant: String.t(),
          mode: :payment | :subscription,
          reference: String.t(),
          name: String.t(),
          description: String.t() | nil,
          amount: Decimal.t(),
          currency: String.t(),
          interval: String.t() | nil,
          interval_count: pos_integer() | nil,
          trial_days: non_neg_integer() | nil,
          quantity: pos_integer(),
          price_id: String.t() | nil,
          customer_id: String.t() | nil,
          success_url: String.t(),
          cancel_url: String.t(),
          customer_email: String.t() | nil
        }

  @typedoc """
  A change to a running subscription. bill says how the difference is charged:

    * \`:now\` - a new period starts, and its bill is the new price less the unused time
    * \`:full\` - a new period starts at the full price, with nothing given back
    * \`:next_bill\` - the period goes on, and the difference is on the next bill
    * \`:none\` - the period goes on, and nothing is charged before it ends

  credit is taken off the bill of a \`:full\` change, for a period that was refunded in part.
  """
  @type change :: %{
          provider: String.t(),
          tenant: String.t() | nil,
          subscription_id: String.t(),
          price_id: String.t() | nil,
          quantity: pos_integer(),
          bill: :now | :full | :next_bill | :none,
          credit: Decimal.t()
        }

  @typedoc """
  What a change costs: the bill it makes today, below zero when it is in the buyer's favor, and
  what is charged for it. left_over is the credit that stays for later bills.
  """
  @type preview :: %{total: Decimal.t(), charge_today: Decimal.t(), left_over: Decimal.t()}

  @typedoc """
  One bill of a subscription; its total is below zero when it is in the buyer's favor. credit_used
  is what the buyer's credit paid of it. url is the provider's page to pay it on, while it is open.
  """
  @type bill :: %{
          id: String.t(),
          status: String.t(),
          total: Decimal.t(),
          amount_paid: Decimal.t(),
          credit_used: Decimal.t(),
          currency: String.t(),
          payment_id: String.t() | nil,
          billed_at: DateTime.t() | nil,
          url: String.t() | nil
        }

  @type checkout :: %{id: String.t(), url: String.t()}
  @type checkout_status :: %{
          status: String.t(),
          payment_id: String.t() | nil,
          subscription_id: String.t() | nil
        }
  @type subscription_status :: %{
          status: String.t(),
          current_period_start: DateTime.t() | nil,
          current_period_end: DateTime.t() | nil,
          cancel_at_period_end: boolean(),
          canceled_at: DateTime.t() | nil,
          trial_end: DateTime.t() | nil,
          customer_id: String.t() | nil,
          price_id: String.t() | nil,
          quantity: pos_integer()
        }

  @callback providers() :: [String.t()]
  @callback checkout(checkout_request()) :: {:ok, checkout()} | {:error, term()}
  @callback fetch_checkout(
              provider :: String.t(),
              checkout_id :: String.t(),
              tenant :: String.t()
            ) ::
              {:ok, checkout_status()} | {:error, term()}
  @doc """
  Ends an open checkout so it can no longer be paid. :given_up where the provider takes the money
  only once the app reads the checkout, so it is enough to forget it; {:error, :unsupported} where
  it cannot be ended
  """
  @callback expire_checkout(
              provider :: String.t(),
              checkout_id :: String.t(),
              tenant :: String.t()
            ) :: :ok | :given_up | {:error, term()}
  @callback fetch_subscription(
              provider :: String.t(),
              subscription_id :: String.t(),
              tenant :: String.t()
            ) ::
              {:ok, subscription_status()} | {:error, term()}
  @callback cancel_subscription(
              provider :: String.t(),
              subscription_id :: String.t(),
              tenant :: String.t()
            ) ::
              {:ok, subscription_status()} | {:error, term()}
  @callback end_subscription(
              provider :: String.t(),
              subscription_id :: String.t(),
              tenant :: String.t()
            ) ::
              {:ok, subscription_status()} | {:error, term()}
  @callback resume_subscription(
              provider :: String.t(),
              subscription_id :: String.t(),
              tenant :: String.t()
            ) ::
              {:ok, subscription_status()} | {:error, term()}
  @callback changes_in_place?(provider :: String.t()) :: boolean()
  @callback ensure_price(provider :: String.t(), plan :: struct(), tenant :: String.t()) ::
              {:ok, String.t() | nil} | {:error, term()}
  @callback preview_change(change()) :: {:ok, preview()} | {:error, term()}
  @callback change_subscription(change()) :: {:ok, subscription_status()} | {:error, term()}
  @callback list_bills(
              provider :: String.t(),
              subscription_id :: String.t(),
              tenant :: String.t()
            ) ::
              {:ok, [bill()]} | {:error, term()}
  @callback refund(provider :: String.t(), payment_id :: String.t(), tenant :: String.t()) ::
              :ok | {:error, term()}
  @doc "How much of a payment was given back so far, by the app or in the provider's dashboard"
  @callback refunded_amount(
              provider :: String.t(),
              payment_id :: String.t(),
              tenant :: String.t()
            ) :: {:ok, Decimal.t()} | {:error, term()}
  @doc "The newest refunds of all payments; [] where the provider keeps no such list"
  @callback recent_refunds(provider :: String.t(), tenant :: String.t()) ::
              {:ok, [%{payment_id: String.t(), amount: Decimal.t()}]} | {:error, term()}
  @callback refund_bill(
              provider :: String.t(),
              payment_id :: String.t(),
              tenant :: String.t(),
              part :: %{amount: Decimal.t(), currency: String.t(), reference: String.t()}
            ) :: :ok | {:error, term()}

  @doc "The configured gateway adapter (:payments_gateway), MishkaPay by default"
  def impl,
    do:
      Application.get_env(
        :${BillingApp},
        :payments_gateway,
        ${Web}.Payments.Gateway.MishkaPay
      )

  @doc "Provider ids the adapter can check out with"
  def providers, do: impl().providers()
  @doc "Opens a provider checkout for the request and answers its id and url"
  def checkout(request), do: impl().checkout(request)
  @doc "Reads a checkout's current state from the provider with the tenant's keys"
  def fetch_checkout(provider, id, tenant), do: impl().fetch_checkout(provider, id, tenant)
  @doc "Ends an open checkout at the provider, so it can no longer be paid"
  def expire_checkout(provider, checkout_id, tenant),
    do: impl().expire_checkout(provider, checkout_id, tenant)

  @doc "Reads how much of a payment was given back so far, with the tenant's keys"
  def refunded_amount(provider, payment_id, tenant),
    do: impl().refunded_amount(provider, payment_id, tenant)

  @doc "Lists the newest refunds, with the tenant's keys"
  def recent_refunds(provider, tenant), do: impl().recent_refunds(provider, tenant)

  @doc "Reads a subscription's status and periods from the provider with the tenant's keys"
  def fetch_subscription(provider, id, tenant),
    do: impl().fetch_subscription(provider, id, tenant)

  @doc "Cancels a subscription, with its paid period where the provider can, with the tenant's keys"
  def cancel_subscription(provider, id, tenant),
    do: impl().cancel_subscription(provider, id, tenant)

  @doc "Ends a subscription at the provider at once"
  def end_subscription(provider, id, tenant), do: impl().end_subscription(provider, id, tenant)

  @doc "Takes back a cancel that waits for the period's end"
  def resume_subscription(provider, id, tenant),
    do: impl().resume_subscription(provider, id, tenant)

  @doc "Whether the provider can change a running subscription's plan and quantity"
  def changes_in_place?(provider), do: impl().changes_in_place?(provider)

  @doc "The provider's price for a plan, made on first use; nil when it keeps no prices"
  def ensure_price(provider, plan, tenant), do: impl().ensure_price(provider, plan, tenant)

  @doc "What a change would cost, without making it"
  def preview_change(change), do: impl().preview_change(change)

  @doc "Changes a running subscription; when its charge fails, nothing changes"
  def change_subscription(change), do: impl().change_subscription(change)

  @doc "A subscription's newest bills"
  def list_bills(provider, id, tenant), do: impl().list_bills(provider, id, tenant)

  @doc "Refunds a provider payment with the tenant's keys"
  def refund(provider, id, tenant), do: impl().refund(provider, id, tenant)

  @doc "Gives back part of a subscription's bill; the same reference never pays twice"
  def refund_bill(provider, id, tenant, part), do: impl().refund_bill(provider, id, tenant, part)
end
`;

const mishka_gateway = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway.MishkaPay do
  @moduledoc """
  Gateway adapter over mishka_pay. Keys come from \`${Web}.Payments.Keys\` for each tenant (the
  master account); mishka_pay adds providers beyond Stripe and PayPal as its own plugins.

  ## Examples

      ${Web}.Payments.Gateway.MishkaPay.providers()
      ${Web}.Payments.Gateway.MishkaPay.fetch_checkout("stripe", checkout_id, tenant)

  A completed checkout may still wait for its money, as with a bank debit, and may have been refunded
  since: the payment's own status tells.
  Canceling ends a subscription with its paid period, or at once where the provider has no such
  cancel (PayPal).

  Stripe changes a running subscription in place. PayPal cannot, so its buyer approves a new one,
  and what is left of the old one is refunded. That refund is a raw request: mishka_pay's own
  PayPal refund takes an Order's id only, and a subscription's bill is a capture. A bill in the
  buyer's favor has no total in mishka_pay, so its lines are added up.
  Asking again for a refund that already went back answers :ok. PayPal names no refunded amount for
  a subscription's bill (it is no Order), only that all of it went back.
  """
  @behaviour ${Web}.Payments.Gateway

  alias MishkaPay.Errors.Unsupported
  alias MishkaPay.Money

  @billing %{
    now: %{proration: :always_invoice, billing_cycle_anchor: :now},
    full: %{proration: :none, billing_cycle_anchor: :now},
    next_bill: %{proration: :create_prorations},
    none: %{proration: :none}
  }
  @bill_statuses %{paid: "paid", open: "pending", uncollectible: "failed", void: "canceled"}
  @payment_statuses %{
    pending: "pending",
    requires_action: "pending",
    authorized: "pending",
    failed: "failed",
    canceled: "canceled",
    partially_refunded: "partially_refunded",
    refunded: "refunded"
  }
  @not_refunded [:failed, :canceled, "FAILED", "CANCELLED"]
  @paypal_whole ~w(HUF JPY TWD)
  @bills_read 24
  @refunds_read 100
  @lines_sent 10
  @lines_read 100

  @impl true
  def providers, do: MishkaPay.Application.plugins() |> Enum.map(&provider_id/1)

  defp provider_id(MishkaPay.Providers.Stripe), do: "stripe"
  defp provider_id(MishkaPay.Providers.PayPal), do: "paypal"
  defp provider_id(module), do: module |> Module.split() |> List.last() |> Macro.underscore()

  @impl true
  def checkout(%{mode: mode} = request) do
    case request |> checkout_attrs(mode) |> MishkaPay.checkout() do
      {:ok, checkout} -> {:ok, %{id: checkout.id, url: checkout.url}}
      error -> error
    end
  end

  defp checkout_attrs(request, :subscription),
    do:
      request
      |> checkout_attrs(:payment)
      |> Map.merge(%{mode: :subscription, trial_days: positive(request.trial_days)})
      |> Map.reject(fn {_key, value} -> is_nil(value) end)
      |> Map.put(:items, [subscription_item(request)])

  defp checkout_attrs(request, :payment) do
    %{
      provider: request.provider,
      tenant: request.tenant,
      reference: request.reference,
      success_url: request.success_url,
      cancel_url: request.cancel_url,
      customer: customer(request),
      items: [named_item(request)]
    }
    |> Map.reject(fn {_key, value} -> is_nil(value) end)
  end

  defp subscription_item(%{price_id: id, quantity: quantity}) when is_binary(id),
    do: %{id: id, quantity: quantity}

  defp subscription_item(%{quantity: quantity} = request),
    do: request |> named_item() |> Map.merge(interval(request)) |> Map.put(:quantity, quantity)

  defp named_item(%{name: name, amount: amount, currency: currency}),
    do: %{name: name, amount: money(amount, currency)}

  defp interval(%{interval: interval, interval_count: count}),
    do: %{interval: String.to_existing_atom(interval), interval_count: count || 1}

  defp money(amount, currency),
    do: %{amount: Decimal.to_string(amount, :normal), currency: currency}

  defp customer(%{customer_id: id}) when is_binary(id), do: %{id: id}
  defp customer(%{customer_email: email}) when is_binary(email), do: %{email: email}
  defp customer(_request), do: nil

  defp positive(days) when is_integer(days) and days > 0, do: days
  defp positive(_days), do: nil

  @impl true
  def fetch_checkout(provider, id, tenant) do
    with {:ok, checkout} <- MishkaPay.fetch_checkout(provider, id, tenant),
         {:ok, status} <- payment_status(provider, checkout, tenant) do
      {:ok,
       %{
         status: status,
         payment_id: checkout.payment_id,
         subscription_id: checkout.subscription_id
       }}
    end
  end

  defp payment_status(provider, %{status: :complete, payment_id: id}, tenant)
       when is_binary(id) do
    with {:ok, %{status: status}} <- MishkaPay.fetch_payment(provider, id, tenant),
         do: {:ok, Map.get(@payment_statuses, status, "paid")}
  end

  defp payment_status(_provider, checkout, _tenant), do: {:ok, checkout_status(checkout.status)}

  defp checkout_status(:complete), do: "paid"
  defp checkout_status(:expired), do: "canceled"
  defp checkout_status(_open), do: "pending"

  # A PayPal subscription is charged once approved, an Order only when the app captures it
  @impl true
  def expire_checkout("paypal", "I-" <> _subscription, _tenant), do: {:error, :unsupported}
  def expire_checkout("paypal", _order, _tenant), do: :given_up

  def expire_checkout(provider, id, tenant) do
    case MishkaPay.expire_checkout(provider, id, tenant) do
      {:ok, _expired} -> :ok
      {:error, %Unsupported{}} -> {:error, :unsupported}
      error -> error
    end
  end

  @impl true
  def fetch_subscription(provider, id, tenant) do
    with {:ok, subscription} <- MishkaPay.fetch_subscription(provider, id, tenant),
         do: {:ok, subscription_status(subscription)}
  end

  @impl true
  def cancel_subscription(provider, id, tenant),
    do: provider |> cancel_at_period_end(id, tenant) |> canceled(provider, id, tenant)

  defp canceled({:ok, subscription}, _provider, _id, _tenant),
    do: {:ok, subscription_status(subscription)}

  # One that ended already refuses to be canceled
  defp canceled(error, provider, id, tenant) do
    case fetch_subscription(provider, id, tenant) do
      {:ok, %{status: "canceled"} = state} -> {:ok, state}
      _runs_or_unknown -> error
    end
  end

  defp cancel_at_period_end(provider, id, tenant) do
    case MishkaPay.cancel_subscription(provider, id, tenant, at: :period_end) do
      {:error, %Unsupported{}} -> MishkaPay.cancel_subscription(provider, id, tenant, at: :now)
      answer -> answer
    end
  end

  @impl true
  def end_subscription(provider, id, tenant) do
    provider
    |> MishkaPay.cancel_subscription(id, tenant, at: :now)
    |> canceled(provider, id, tenant)
  end

  @impl true
  def resume_subscription(provider, id, tenant) do
    with {:ok, subscription} <- MishkaPay.resume_subscription(provider, id, tenant),
         do: {:ok, subscription_status(subscription)}
  end

  @impl true
  def changes_in_place?(provider), do: provider != "paypal"

  @impl true
  def ensure_price("paypal", _plan, _tenant), do: {:ok, nil}

  def ensure_price(provider, plan, tenant) do
    case MishkaPay.list_prices(provider, tenant, lookup_key: plan.id, limit: 1) do
      {:ok, %{items: [price | _]}} -> {:ok, price.id}
      {:ok, _none} -> create_price(plan, %{provider: provider, tenant: tenant})
      error -> error
    end
  end

  defp create_price(plan, catalog) do
    with {:ok, product} <- catalog |> Map.put(:name, plan.name) |> MishkaPay.create_product(),
         {:ok, price} <-
           plan
           |> interval()
           |> Map.merge(catalog)
           |> Map.merge(%{
             product_id: product.id,
             lookup_key: plan.id,
             amount: money(plan.price, plan.currency)
           })
           |> MishkaPay.create_price() do
      {:ok, price.id}
    end
  end

  @impl true
  def preview_change(change) do
    with {:ok, invoice} <- change |> change_attrs() |> MishkaPay.preview_subscription_change(),
         {:ok, total} <- total(invoice, change),
         total = Decimal.sub(total, change.credit),
         due = invoice.amount_due |> amount() |> Decimal.sub(change.credit),
         {:ok, left_over} <- left_over(invoice, change, %{total: total, due: due}),
         do: {:ok, %{total: total, charge_today: Decimal.max(due, 0), left_over: left_over}}
  end

  # Only a bill that credit pays whole leaves any. The customer may have had some before
  defp left_over(%{customer_id: customer}, change, %{total: total, due: due}) do
    if Decimal.positive?(due) do
      {:ok, Decimal.new(0)}
    else
      with {:ok, balance} <- balance(change, customer),
           do: {:ok, balance |> Decimal.add(total) |> Decimal.negate() |> Decimal.max(0)}
    end
  end

  # Below zero is credit
  defp balance(_change, nil), do: {:ok, Decimal.new(0)}

  defp balance(%{provider: provider, tenant: tenant}, customer) do
    with {:ok, %{items: entries}} <-
           MishkaPay.list_customer_balance(provider, customer, tenant, limit: 1),
         do: {:ok, entries |> Enum.map(&amount(&1.ending_balance)) |> sum()}
  end

  @impl true
  def change_subscription(%{provider: provider, subscription_id: id, tenant: tenant} = change) do
    with {:ok, before} <- MishkaPay.fetch_subscription(provider, id, tenant),
         restarts? = before.cancel_at_period_end == true and is_binary(change.price_id) do
      with {:ok, _going_on} <- take_back_cancel(before, change, restarts?),
           {:ok, _given} <- give_credit(before, change, change.credit) do
        change_now(before, change, restarts?)
      else
        error -> put_back_cancel(error, change, restarts?)
      end
    end
  end

  defp change_now(before, change, restarts?) do
    case change |> change_attrs() |> MishkaPay.change_subscription() do
      {:ok, subscription} -> {:ok, subscription_status(subscription)}
      error -> unless_changed(error, before, change, restarts?)
    end
  end

  # A lost answer looks like a refusal, so what the provider has now decides
  defp unless_changed(error, before, %{price_id: price_id} = change, restarts?) do
    case MishkaPay.fetch_subscription(change.provider, change.subscription_id, change.tenant) do
      {:ok, %{items: [%{id: ^price_id} | _]} = changed} ->
        {:ok, subscription_status(changed)}

      {:ok, _unchanged} ->
        _taken_back = twice(fn -> give_credit(before, change, Decimal.new(0)) end)
        put_back_cancel(error, change, restarts?)

      # Should it have gone through, a plan that ends is safer than one that renews unasked
      _unknown ->
        put_back_cancel(error, change, restarts?)
    end
  end

  # Credit on the customer's balance comes off their next bill. What an earlier try left there for
  # the same bill counts, so a bill's credit is given once
  defp give_credit(before, %{credit: credit} = change, wanted) do
    if Decimal.equal?(credit, 0) do
      {:ok, :nothing}
    else
      reason = "Unused time of the plan before (#{change[:credit_for]})"

      with {:ok, given} <- given_credit(before, change, reason),
           do: add_to_balance(before, change, Decimal.sub(given, wanted), reason)
    end
  end

  defp given_credit(%{customer_id: customer}, %{provider: provider, tenant: tenant}, reason) do
    with {:ok, %{items: entries}} <-
           MishkaPay.list_customer_balance(provider, customer, tenant, limit: @refunds_read) do
      {:ok,
       entries
       |> Enum.filter(&(&1.description == reason))
       |> Enum.reduce(Decimal.new(0), &Decimal.sub(&2, amount(&1.amount)))}
    end
  end

  # An amount below zero is credit
  defp add_to_balance(%{customer_id: customer, items: items}, change, amount, reason) do
    if Decimal.equal?(amount, 0) do
      {:ok, :nothing}
    else
      [%{amount: %{currency: currency}} | _] = items
      money = money(amount, currency)
      more = [description: reason]
      MishkaPay.adjust_customer_balance(change.provider, customer, money, change.tenant, more)
    end
  end

  defp twice(call), do: with({:error, _refused} <- call.(), do: call.())

  defp change_attrs(%{bill: bill} = change) do
    change
    |> Map.take([:provider, :tenant, :subscription_id, :price_id, :quantity])
    |> Map.put(:payment_behavior, :error_if_incomplete)
    |> Map.merge(@billing[bill])
    |> Map.reject(fn {_key, value} -> is_nil(value) end)
  end

  defp take_back_cancel(subscription, _change, false), do: {:ok, subscription}

  defp take_back_cancel(_subscription, change, true),
    do: MishkaPay.resume_subscription(change.provider, change.subscription_id, change.tenant)

  defp put_back_cancel(error, _change, false), do: error

  defp put_back_cancel(error, change, true) do
    %{provider: provider, subscription_id: id, tenant: tenant} = change
    with {:ok, _canceled} <- twice(fn -> cancel_at_period_end(provider, id, tenant) end), do: error
  end

  @impl true
  def list_bills(provider, id, tenant) do
    with {:ok, %{items: invoices}} <-
           MishkaPay.list_invoices(provider, tenant, subscription_id: id, limit: @bills_read) do
      invoices
      |> Enum.filter(&@bill_statuses[&1.status])
      |> Enum.reverse()
      |> Enum.reduce_while({:ok, []}, &add_bill(&1, &2, %{provider: provider, tenant: tenant}))
    end
  end

  defp add_bill(invoice, {:ok, bills}, account) do
    case total(invoice, account) do
      {:ok, total} -> {:cont, {:ok, [bill(invoice, total) | bills]}}
      error -> {:halt, error}
    end
  end

  defp bill(invoice, total) do
    %{
      id: invoice.id,
      status: @bill_statuses[invoice.status],
      total: total,
      amount_paid: amount(invoice.amount_paid),
      credit_used: credit_used(invoice, total),
      currency: Atom.to_string(invoice.amount_due.currency),
      payment_id: invoice.payment_id || transaction_id(invoice),
      billed_at: invoice.created_at,
      url: if(invoice.status == :open, do: invoice.hosted_url)
    }
  end

  # Unused time is a line below zero. What was not charged came off the customer's balance
  defp credit_used(%{status: :paid, lines: lines, amount_paid: paid}, total) do
    unused = (lines || []) |> Enum.map(&Decimal.min(amount(&1.amount), 0)) |> sum()
    total |> Decimal.sub(amount(paid)) |> Decimal.max(0) |> Decimal.sub(unused)
  end

  defp credit_used(_unpaid, _total), do: Decimal.new(0)

  defp transaction_id(%{provider: "paypal", id: id}), do: id
  defp transaction_id(_invoice), do: nil

  # A bill comes with its first lines only
  defp total(%{total: nil, lines: lines} = invoice, account) when length(lines) >= @lines_sent do
    with {:ok, cents} <- add_lines(%{id: invoice.id, after: nil}, account, 0),
         {:ok, total} <- Money.signed_from_minor(cents, invoice.amount_due.currency),
         do: {:ok, total.amount}
  end

  defp total(%{total: nil, lines: lines}, _account),
    do: {:ok, lines |> Enum.map(&amount(&1.amount)) |> sum()}

  defp total(%{total: total}, _account), do: {:ok, total.amount}

  defp add_lines(%{id: id, after: last} = bill, account, cents) do
    request = %{
      provider: account.provider,
      tenant: account.tenant,
      path: "/v1/invoices/#{id}/lines",
      params: page(last)
    }

    with {:ok, %{"data" => lines} = answer} <- MishkaPay.request(request) do
      cents = Enum.reduce(lines, cents, &(&1["amount"] + &2))

      if answer["has_more"],
        do: add_lines(%{bill | after: List.last(lines)["id"]}, account, cents),
        else: {:ok, cents}
    end
  end

  defp page(nil), do: %{"limit" => @lines_read}
  defp page(last), do: %{"limit" => @lines_read, "starting_after" => last}

  defp amount(nil), do: Decimal.new(0)
  defp amount(money), do: money.amount

  defp sum(amounts), do: Enum.reduce(amounts, Decimal.new(0), &Decimal.add/2)

  defp ends_with_period?(%{provider: "paypal", status: :canceled}), do: true
  defp ends_with_period?(subscription), do: subscription.cancel_at_period_end || false

  defp subscription_status(subscription) do
    item = List.first(subscription.items) || %{id: nil, quantity: 1}

    %{
      status: Atom.to_string(subscription.status),
      current_period_start: subscription.current_period_start,
      current_period_end: subscription.current_period_end,
      cancel_at_period_end: ends_with_period?(subscription),
      canceled_at: subscription.canceled_at,
      trial_end: subscription.trial_end,
      customer_id: subscription.customer_id,
      price_id: item.id,
      quantity: item.quantity || 1
    }
  end

  @impl true
  def refund(provider, payment_id, tenant) do
    %{
      provider: provider,
      tenant: tenant,
      payment_id: payment_id,
      reference: "refund-" <> payment_id
    }
    |> MishkaPay.refund()
    |> refunded()
  end

  @impl true
  def refunded_amount(provider, payment_id, tenant) do
    case MishkaPay.fetch_payment(provider, payment_id, tenant) do
      {:ok, %{amount_refunded: refunded}} -> {:ok, amount(refunded)}
      {:error, %{status: 404}} when provider == "paypal" -> refunded_capture(payment_id, tenant)
      error -> error
    end
  end

  defp refunded_capture(id, tenant) do
    request = %{provider: "paypal", tenant: tenant, path: "/v2/payments/captures/#{id}"}

    case MishkaPay.request(request) do
      {:ok, %{"status" => "REFUNDED", "amount" => %{"value" => all}}} -> {:ok, Decimal.new(all)}
      {:ok, _kept} -> {:ok, Decimal.new(0)}
      {:error, %{status: 404}} -> {:ok, Decimal.new(0)}
      error -> error
    end
  end

  @impl true
  def recent_refunds("paypal", _tenant), do: {:ok, []}

  def recent_refunds(provider, tenant) do
    case MishkaPay.list_refunds(provider, tenant, limit: @refunds_read) do
      {:ok, %{items: refunds}} -> {:ok, refunds |> Enum.filter(&went_back?/1) |> Enum.map(&part/1)}
      {:error, %Unsupported{}} -> {:ok, []}
      error -> error
    end
  end

  defp went_back?(%{status: status, payment_id: id}),
    do: is_binary(id) and status not in @not_refunded

  defp part(%{payment_id: id, amount: amount}), do: %{payment_id: id, amount: amount(amount)}

  @impl true
  def refund_bill("paypal", payment_id, tenant, %{amount: amount, currency: currency} = part) do
    %{
      provider: "paypal",
      tenant: tenant,
      method: :post,
      path: "/v2/payments/captures/#{payment_id}/refund",
      params: %{
        "amount" => %{"value" => paypal_value(amount, currency), "currency_code" => currency}
      },
      reference: part.reference
    }
    |> MishkaPay.request()
    |> refunded()
  end

  def refund_bill(provider, payment_id, tenant, %{amount: amount, currency: currency} = part) do
    %{
      provider: provider,
      tenant: tenant,
      payment_id: payment_id,
      amount: money(amount, currency),
      reference: part.reference
    }
    |> MishkaPay.refund()
    |> refunded()
    |> already_refunded(provider, payment_id, tenant, part.reference)
  end

  defp paypal_value(amount, currency) do
    decimals = if currency in @paypal_whole, do: 0, else: 2
    amount |> Decimal.round(decimals) |> Decimal.to_string(:normal)
  end

  # The answer to an earlier try may have got lost, or all of the bill went back by hand
  defp already_refunded(:ok, _provider, _payment_id, _tenant, _reference), do: :ok

  defp already_refunded(error, provider, payment_id, tenant, reference) do
    with {:ok, %{status: status}} when status != :refunded <-
           MishkaPay.fetch_payment(provider, payment_id, tenant),
         {:ok, %{items: refunds}} <-
           MishkaPay.list_refunds(provider, tenant, payment_id: payment_id, limit: @refunds_read),
         false <- Enum.any?(refunds, &(&1.reference == reference and went_back?(&1))) do
      error
    else
      {:ok, %{status: :refunded}} -> :ok
      true -> :ok
      _unknown -> error
    end
  end

  defp refunded({:ok, %{status: status}}) when status in @not_refunded,
    do: {:error, :refund_failed}

  defp refunded({:ok, %{"status" => status}}) when status in @not_refunded,
    do: {:error, :refund_failed}

  defp refunded({:ok, _refund}), do: :ok
  defp refunded(error), do: error
end
`;

/** Tests and dev without keys: answers every call locally */
const fake_gateway = ({
  Web,
  BillingApp,
}: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway.Fake do
  @moduledoc """
  A gateway that charges nothing, for tests and for dev before keys exist.

  Checkouts open at a local URL and complete when \`complete/1\` marks them paid. Set it in config/test.exs, or in dev before keys exist:

      config :${BillingApp}, :payments_gateway, ${Web}.Payments.Gateway.Fake

  ## Examples

      {:ok, checkout} = ${Web}.Payments.Gateway.Fake.checkout(%{provider: "fake"})
      ${Web}.Payments.Gateway.Fake.complete(checkout.id)

  As with the real providers, "stripe" switches plans in place and "paypal" does not. Periods are
  30 days; \`pass_days/2\` and \`renew/1\` move time on, and \`decline/1\` refuses charges.
  """
  @behaviour ${Web}.Payments.Gateway

  alias MishkaPay.Errors.Declined

  @table __MODULE__

  @impl true
  def providers, do: ["stripe", "paypal", "fake"]

  @impl true
  def checkout(%{provider: provider} = request) do
    case provider in providers() do
      true ->
        id = "fake_cs_" <> Integer.to_string(System.unique_integer([:positive]))
        put(id, %{status: "pending", payment_id: nil, subscription_id: nil, request: request})
        put(:last_request, request)
        {:ok, %{id: id, url: "https://checkout.invalid/" <> id}}

      false ->
        {:error, :unknown_provider}
    end
  end

  @impl true
  def fetch_checkout(_provider, id, _tenant) do
    case get(id) do
      nil -> {:error, :not_found}
      checkout -> {:ok, Map.take(checkout, [:status, :payment_id, :subscription_id])}
    end
  end

  @impl true
  def expire_checkout("paypal", id, _tenant) do
    case get(id) do
      %{request: %{mode: :payment}} -> :given_up
      _subscription -> {:error, :unsupported}
    end
  end

  def expire_checkout(_provider, id, _tenant) do
    case get(id) do
      %{status: "pending"} = checkout -> put(id, %{checkout | status: "canceled"}) && :ok
      _paid_or_ended -> {:error, :not_open}
    end
  end

  @impl true
  def fetch_subscription(_provider, id, _tenant) do
    case get(id) do
      nil -> {:error, :not_found}
      subscription -> {:ok, subscription}
    end
  end

  @impl true
  def cancel_subscription("paypal", id, _tenant) do
    canceled = %{status: "canceled", current_period_end: nil, cancel_at_period_end: true}
    update(id, &Map.merge(&1, canceled))
  end

  def cancel_subscription(_provider, id, _tenant),
    do: update(id, &%{&1 | cancel_at_period_end: true, canceled_at: now()})

  @impl true
  def end_subscription(_provider, id, _tenant),
    do: update(id, &%{&1 | status: "canceled", canceled_at: now()})

  @impl true
  def resume_subscription(_provider, id, _tenant),
    do: update(id, &%{&1 | cancel_at_period_end: false, canceled_at: nil})

  @impl true
  def changes_in_place?(provider), do: provider != "paypal"

  @impl true
  def ensure_price("paypal", _plan, _tenant), do: {:ok, nil}

  def ensure_price(_provider, plan, _tenant) do
    id = "fake_price_" <> plan.id
    put(id, plan.price)
    {:ok, id}
  end

  @impl true
  def preview_change(%{subscription_id: id, bill: bill} = change) do
    credit = if bill == :now, do: unused(get(id)), else: change.credit
    total = change |> new_period_price() |> Decimal.sub(credit)
    left_over = total |> Decimal.negate() |> Decimal.max(0)
    {:ok, %{total: total, charge_today: Decimal.max(total, 0), left_over: left_over}}
  end

  defp new_period_price(%{bill: bill, price_id: price_id, quantity: quantity})
       when bill in [:now, :full],
       do: Decimal.mult(get(price_id), quantity)

  defp new_period_price(_change), do: Decimal.new(0)

  defp unused(%{current_period_start: start, current_period_end: ends} = subscription) do
    subscription.amount
    |> Decimal.mult(subscription.quantity)
    |> Decimal.mult(DateTime.diff(ends, now()))
    |> Decimal.div(DateTime.diff(ends, start))
    |> Decimal.round(2)
  end

  @impl true
  def change_subscription(%{subscription_id: id, quantity: quantity} = change) do
    with {:ok, preview} <- preview_change(change),
         :ok <- pay(preview.charge_today) do
      start_period(change, preview)
      update(id, &(&1 |> Map.put(:quantity, quantity) |> Map.merge(sold(change.price_id))))
    end
  end

  defp sold(nil), do: %{}

  defp sold(price_id),
    do: %{
      price_id: price_id,
      amount: get(price_id),
      cancel_at_period_end: false,
      canceled_at: nil
    }

  defp pay(amount) do
    if get(:declines) && Decimal.positive?(amount),
      do: {:error, Declined.exception(provider: "stripe", reason: "card_declined")},
      else: :ok
  end

  defp start_period(%{bill: bill, subscription_id: id} = change, %{total: total})
       when bill in [:now, :full] do
    update(id, &Map.merge(&1, period(now())))
    add_bill(id, total, change |> new_period_price() |> Decimal.sub(total))
  end

  defp start_period(_change, _preview), do: :ok

  @impl true
  def list_bills(_provider, id, _tenant), do: {:ok, get({:bills, id}) || []}

  @impl true
  def refund(_provider, _payment_id, _tenant), do: :ok

  @impl true
  def refunded_amount(_provider, payment_id, _tenant) do
    by_app = for {_reference, {^payment_id, amount}} <- refunds(), do: amount
    {:ok, Enum.reduce(by_app, get({:refunded, payment_id}) || Decimal.new(0), &Decimal.add/2)}
  end

  @impl true
  def recent_refunds(provider, tenant) do
    by_hand = for {{:refunded, id}, _amount} <- :ets.tab2list(table()), do: id
    by_app = for {_reference, {id, _amount}} <- refunds(), do: id

    {:ok,
     for id <- Enum.uniq(by_hand ++ by_app) do
       {:ok, amount} = refunded_amount(provider, id, tenant)
       %{payment_id: id, amount: amount}
     end}
  end

  @doc "Gives part of a payment back outside the app, as in the provider's dashboard"
  def refund_in_dashboard(payment_id, amount), do: put({:refunded, payment_id}, amount)

  @impl true
  def refund_bill(_provider, payment_id, _tenant, part) do
    put(:refunds, Map.put(refunds(), part.reference, {payment_id, part.amount}))
    :ok
  end

  @doc """
  Marks a fake checkout paid, as the provider would once the buyer pays; a subscription starts
  active. An ended checkout cannot be paid.
  """
  def complete(id) do
    case get(id) do
      %{status: "canceled"} ->
        {:error, :ended}

      %{request: request} = checkout ->
        put(id, checkout |> Map.put(:status, "paid") |> Map.merge(sold(request.mode, id, request)))
    end
  end

  defp sold(:payment, id, _request), do: %{payment_id: "fake_pi_" <> id}

  defp sold(:subscription, id, request),
    do: %{subscription_id: start_subscription("fake_sub_" <> id, request)}

  @doc "Sets a fake subscription's status, as a provider's webhook would report it"
  def set_subscription_status(id, status), do: update(id, &%{&1 | status: status})

  @doc "Lets days of a fake subscription's period go by"
  def pass_days(id, days) do
    update(id, fn %{current_period_start: start, current_period_end: ends} = subscription ->
      %{
        subscription
        | current_period_start: DateTime.add(start, -days, :day),
          current_period_end: DateTime.add(ends, -days, :day)
      }
    end)
  end

  @doc "Starts a fake subscription's next period and bills it, as a provider does by itself"
  def renew(id) do
    {:ok, %{amount: amount, quantity: quantity}} = update(id, &Map.merge(&1, period(now())))
    add_bill(id, Decimal.mult(amount, quantity))
  end

  @doc "Declines every charge from now on, or stops declining them"
  def decline(declines?), do: put(:declines, declines?)

  @doc "The last checkout request sent, for assertions"
  def last_request, do: get(:last_request)

  @doc "What was given back, as reference => {payment id, amount}"
  def refunds, do: get(:refunds) || %{}

  defp start_subscription(id, request) do
    trial = request.trial_days || 0
    start = now()

    put(
      id,
      Map.merge(period(start), %{
        status: if(trial > 0, do: "trialing", else: "active"),
        trial_end: if(trial > 0, do: DateTime.add(start, trial, :day)),
        customer_id: "fake_cus_" <> id,
        price_id: request.price_id,
        amount: request.amount,
        quantity: request.quantity
      })
    )

    billed = if trial > 0, do: 0, else: request.quantity
    add_bill(id, Decimal.mult(request.amount, billed))
    id
  end

  defp period(start) do
    %{
      current_period_start: start,
      current_period_end: DateTime.add(start, 30, :day),
      cancel_at_period_end: false,
      canceled_at: nil
    }
  end

  defp add_bill(id, total, credit_used \\\\ Decimal.new(0)) do
    bills = get({:bills, id}) || []
    number = "#{id}_#{length(bills) + 1}"

    bill = %{
      id: "fake_in_" <> number,
      status: "paid",
      total: total,
      amount_paid: Decimal.max(total, 0),
      credit_used: credit_used,
      currency: "USD",
      payment_id: if(Decimal.positive?(total), do: "fake_pi_" <> number),
      billed_at: DateTime.add(now(), length(bills)),
      url: nil
    }

    put({:bills, id}, [bill | bills])
  end

  defp now, do: DateTime.utc_now() |> DateTime.truncate(:second)

  defp update(id, change) do
    case get(id) do
      nil ->
        {:error, :not_found}

      subscription ->
        changed = change.(subscription)
        put(id, changed)
        {:ok, changed}
    end
  end

  defp put(id, value), do: :ets.insert(table(), {id, value})

  defp get(id) do
    case :ets.lookup(table(), id) do
      [{^id, value}] -> value
      [] -> nil
    end
  end

  defp table do
    case :ets.whereis(@table) do
      :undefined -> :ets.new(@table, [:named_table, :public, :set])
      _ref -> @table
    end
  end
end
`;

/**
 * mishka_pay reads keys from a plugin per provider and tenant. Every tenant shares the project's keys
 * (config/<env>/external_service_keys/payments.exs, Infisical, or STRIPE_SECRET_KEY style env vars)
 */
const keys = ({ Web, BillingApp }: PaymentsAppData) => `defmodule ${Web}.Payments.Keys do
  @moduledoc """
  Payment keys per provider and tenant (a master account id). Every tenant shares the project's
  keys, resolved at boot into \`config :${BillingApp}, :payments\` from
  config/<env>/external_service_keys/payments.exs, Infisical, or env vars (STRIPE_SECRET_KEY,
  PAYPAL_CLIENT_ID...). Answer per tenant here to give each master account its own.
  A provider whose secret is blank answers nil, so mishka_pay reports MissingCredentials.
  Stripe's merchant of record (Managed Payments) is off: it refuses items without a tax code.
  A Stripe payment may be refunded in parts, so one refunded in part can still give back the rest.

  ## Examples

      ${Web}.Payments.Keys.credentials("stripe", tenant)
  """
  use MishkaPay.Credentials

  @impl MishkaPay.Credentials
  def credentials("stripe", _tenant) do
    stripe = group(:stripe)

    keys(%{
      secret_key: stripe[:secret_key],
      publishable_key: stripe[:publishable_key],
      webhook_secret: stripe[:webhook_secret],
      merchant_of_record: false,
      refunds: :many,
      mode: mode(stripe[:secret_key])
    })
  end

  def credentials("paypal", _tenant) do
    paypal = group(:paypal)

    keys(%{
      secret_key: paypal[:secret],
      publishable_key: paypal[:client_id],
      webhook_secret: paypal[:webhook_id],
      mode: if(paypal[:live] == "true", do: :live, else: :test)
    })
  end

  def credentials(_provider, _tenant), do: nil

  @doc """
  Names the provider account a tenant's keys belong to. Plans and billing accounts keep one price
  and customer id per name, so answer a name per tenant when tenants have keys of their own.
  """
  def provider_account(provider, _tenant), do: provider

  defp group(name) do
    :${BillingApp}
    |> Application.get_env(:payments, [])
    |> Keyword.get(name, [])
    |> Enum.reject(fn {_key, value} -> value in [nil, ""] end)
  end

  defp keys(%{secret_key: nil}), do: nil
  defp keys(keys), do: Map.reject(keys, fn {_key, value} -> is_nil(value) end)

  defp mode("sk_live_" <> _rest), do: :live
  defp mode("rk_live_" <> _rest), do: :live
  defp mode(_key), do: :test
end
`;

/** Webhooks only say something changed; the listener reads the object again from the provider (mishka's rule) */
const listener = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.WebhookListener do
  @moduledoc """
  Syncs the payments and subscriptions a provider's webhook says changed.

  ## Examples

      ${Web}.Payments.WebhookListener.call(%{event: %{provider: "stripe", object_id: id, payment_id: nil, subscription_id: nil}})
  """
  use MishkaInstaller.Event.Hook, event: "mishka_pay:webhook:received"

  @impl true
  def call(%{event: %{provider: provider} = event} = state) do
    ids = Enum.reject([event.object_id, event.payment_id, event.subscription_id], &is_nil/1)

    case ${Web}.Payments.sync_provider_ids(provider, ids) do
      {:ok, _synced} -> {:reply, state}
      {:error, reason} -> {:reply, %{state | failed: inspect(reason)}}
    end
  end

  def call(state), do: {:reply, state}
end
`;

const gen_payments_gateway = async (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data,
    gatewayDir = join(dir, "gateway");
  return Promise.all([
    generateFile({ dir, filename: "gateway.ex", content: gateway(data) }, "gen_payments_gateway"),
    generateFile(
      { dir: gatewayDir, filename: "mishka_pay.ex", content: mishka_gateway(data) },
      "gen_payments_gateway",
    ),
    generateFile(
      { dir: gatewayDir, filename: "fake.ex", content: fake_gateway(data) },
      "gen_payments_gateway",
    ),
    generateFile({ dir, filename: "keys.ex", content: keys(data) }, "gen_payments_gateway"),
    generateFile(
      { dir, filename: "webhook_listener.ex", content: listener(data) },
      "gen_payments_gateway",
    ),
  ]).then((files) => files.flat());
};

export { gen_payments_gateway };
