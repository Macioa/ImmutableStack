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
          success_url: String.t(),
          cancel_url: String.t(),
          customer_email: String.t() | nil
        }

  @type checkout :: %{id: String.t(), url: String.t()}
  @type checkout_status :: %{status: String.t(), payment_id: String.t() | nil, subscription_id: String.t() | nil}
  @type subscription_status :: %{
          status: String.t(),
          current_period_start: DateTime.t() | nil,
          current_period_end: DateTime.t() | nil,
          cancel_at_period_end: boolean(),
          canceled_at: DateTime.t() | nil,
          trial_end: DateTime.t() | nil
        }

  @callback providers() :: [String.t()]
  @callback checkout(checkout_request()) :: {:ok, checkout()} | {:error, term()}
  @callback fetch_checkout(provider :: String.t(), checkout_id :: String.t(), tenant :: String.t()) ::
              {:ok, checkout_status()} | {:error, term()}
  @callback fetch_subscription(provider :: String.t(), subscription_id :: String.t(), tenant :: String.t()) ::
              {:ok, subscription_status()} | {:error, term()}
  @callback cancel_subscription(provider :: String.t(), subscription_id :: String.t(), tenant :: String.t()) ::
              {:ok, subscription_status()} | {:error, term()}
  @callback refund(provider :: String.t(), payment_id :: String.t(), tenant :: String.t()) :: :ok | {:error, term()}

  @doc "The configured gateway adapter (:payments_gateway), MishkaPay by default"
  def impl, do: Application.get_env(:${BillingApp}, :payments_gateway, ${Web}.Payments.Gateway.MishkaPay)

  @doc "Provider ids the adapter can check out with"
  def providers, do: impl().providers()
  @doc "Opens a provider checkout for the request and answers its id and url"
  def checkout(request), do: impl().checkout(request)
  @doc "Reads a checkout's current state from the provider with the tenant's keys"
  def fetch_checkout(provider, id, tenant), do: impl().fetch_checkout(provider, id, tenant)
  @doc "Reads a subscription's status and periods from the provider with the tenant's keys"
  def fetch_subscription(provider, id, tenant), do: impl().fetch_subscription(provider, id, tenant)
  @doc "Cancels a subscription at the provider with the tenant's keys"
  def cancel_subscription(provider, id, tenant), do: impl().cancel_subscription(provider, id, tenant)
  @doc "Refunds a provider payment with the tenant's keys"
  def refund(provider, id, tenant), do: impl().refund(provider, id, tenant)
end
`;

const mishka_gateway = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway.MishkaPay do
  @moduledoc """
  Gateway adapter over mishka_pay. Keys come from \`${Web}.Payments.Keys\` for each tenant (the
  master account); mishka_pay adds providers beyond Stripe and PayPal as its own plugins.

  ## Examples

      ${Web}.Payments.Gateway.MishkaPay.providers()
      ${Web}.Payments.Gateway.MishkaPay.fetch_checkout("stripe", checkout_id, tenant)

  A completed checkout has been paid; whether it was refunded since is the payment's own status.
  Canceling ends a subscription with its paid period, or at once where the provider has no such
  cancel (PayPal).
  """
  @behaviour ${Web}.Payments.Gateway

  alias MishkaPay.Errors.Unsupported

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
      |> update_in([:items, Access.at(0)], &Map.merge(&1, interval_item(request)))

  defp checkout_attrs(request, :payment) do
    %{
      provider: request.provider,
      tenant: request.tenant,
      reference: request.reference,
      success_url: request.success_url,
      cancel_url: request.cancel_url,
      customer: customer(request.customer_email),
      items: [%{name: request.name, amount: %{amount: Decimal.to_string(request.amount), currency: request.currency}}]
    }
    |> Map.reject(fn {_key, value} -> is_nil(value) end)
  end

  defp interval_item(%{interval: interval, interval_count: count}),
    do: %{interval: String.to_existing_atom(interval), interval_count: count || 1}

  defp customer(nil), do: nil
  defp customer(email), do: %{email: email}

  defp positive(days) when is_integer(days) and days > 0, do: days
  defp positive(_days), do: nil

  @impl true
  def fetch_checkout(provider, id, tenant) do
    with {:ok, checkout} <- MishkaPay.fetch_checkout(provider, id, tenant),
         {:ok, status} <- payment_status(provider, checkout, tenant) do
      {:ok, %{status: status, payment_id: checkout.payment_id, subscription_id: checkout.subscription_id}}
    end
  end

  defp payment_status(provider, %{status: :complete, payment_id: id}, tenant) when is_binary(id) do
    case MishkaPay.fetch_payment(provider, id, tenant) do
      {:ok, %{status: status}} when status in [:refunded, :partially_refunded] -> {:ok, Atom.to_string(status)}
      {:ok, _payment} -> {:ok, "paid"}
      error -> error
    end
  end

  defp payment_status(_provider, checkout, _tenant), do: {:ok, checkout_status(checkout.status)}

  defp checkout_status(:complete), do: "paid"
  defp checkout_status(:expired), do: "canceled"
  defp checkout_status(_open), do: "pending"

  @impl true
  def fetch_subscription(provider, id, tenant) do
    with {:ok, subscription} <- MishkaPay.fetch_subscription(provider, id, tenant), do: {:ok, subscription_status(subscription)}
  end

  @impl true
  def cancel_subscription(provider, id, tenant) do
    with {:ok, subscription} <- cancel_at_period_end(provider, id, tenant), do: {:ok, subscription_status(subscription)}
  end

  defp cancel_at_period_end(provider, id, tenant) do
    case MishkaPay.cancel_subscription(provider, id, tenant, at: :period_end) do
      {:error, %Unsupported{}} -> MishkaPay.cancel_subscription(provider, id, tenant, at: :now)
      answer -> answer
    end
  end

  defp subscription_status(subscription) do
    %{
      status: Atom.to_string(subscription.status),
      current_period_start: subscription.current_period_start,
      current_period_end: subscription.current_period_end,
      cancel_at_period_end: subscription.cancel_at_period_end || false,
      canceled_at: subscription.canceled_at,
      trial_end: subscription.trial_end
    }
  end

  @impl true
  def refund(provider, payment_id, tenant) do
    case MishkaPay.refund(%{provider: provider, payment_id: payment_id, tenant: tenant}) do
      {:ok, _refund} -> :ok
      error -> error
    end
  end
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
  """
  @behaviour ${Web}.Payments.Gateway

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
  def fetch_subscription(_provider, id, _tenant) do
    case get(id) do
      nil -> {:error, :not_found}
      subscription -> {:ok, subscription}
    end
  end

  @impl true
  def cancel_subscription(provider, id, tenant) do
    with {:ok, subscription} <- fetch_subscription(provider, id, tenant) do
      canceled = %{subscription | status: "canceled", canceled_at: now()}
      put(id, canceled)
      {:ok, canceled}
    end
  end

  @impl true
  def refund(_provider, _payment_id, _tenant), do: :ok

  @doc "Marks a fake checkout paid, as the provider would once the buyer pays; a subscription starts active"
  def complete(id) do
    %{request: request} = checkout = get(id)
    subscription = if request.mode == :subscription, do: start_subscription("fake_sub_" <> id, request)
    put(id, %{checkout | status: "paid", payment_id: "fake_pi_" <> id, subscription_id: subscription})
  end

  @doc "Sets a fake subscription's status, as a provider's webhook would report it"
  def set_subscription_status(id, status), do: put(id, %{get(id) | status: status})

  @doc "The last checkout request sent, for assertions"
  def last_request, do: get(:last_request)

  defp start_subscription(id, request) do
    start = now()
    trial = request.trial_days || 0

    put(id, %{
      status: if(trial > 0, do: "trialing", else: "active"),
      current_period_start: start,
      current_period_end: DateTime.add(start, 30, :day),
      cancel_at_period_end: false,
      canceled_at: nil,
      trial_end: if(trial > 0, do: DateTime.add(start, trial, :day))
    })

    id
  end

  defp now, do: DateTime.utc_now() |> DateTime.truncate(:second)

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
