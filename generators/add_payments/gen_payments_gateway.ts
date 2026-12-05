import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

// The app talks to one Gateway behaviour; Mishka Pay (Stripe, PayPal) is the default adapter.
// Another processor is a new module with these callbacks, set with config :<auth_app>, :payments_gateway
const gateway = ({ Web, AuthApp }: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway do
  @moduledoc """
  The payment processor the app calls. The default adapter is \`${Web}.Payments.Gateway.MishkaPay\`
  (Stripe and PayPal through mishka_pay). Write another module with these callbacks and set it:

      config :${AuthApp}, :payments_gateway, MyAdapter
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
  @type payment_status :: %{status: String.t(), payment_id: String.t() | nil, subscription_id: String.t() | nil}

  @callback providers() :: [String.t()]
  @callback checkout(checkout_request()) :: {:ok, checkout()} | {:error, term()}
  @callback fetch_checkout(provider :: String.t(), checkout_id :: String.t(), tenant :: String.t()) ::
              {:ok, payment_status()} | {:error, term()}
  @callback refund(provider :: String.t(), payment_id :: String.t(), tenant :: String.t()) :: :ok | {:error, term()}

  def impl, do: Application.get_env(:${AuthApp}, :payments_gateway, ${Web}.Payments.Gateway.MishkaPay)

  def providers, do: impl().providers()
  def checkout(request), do: impl().checkout(request)
  def fetch_checkout(provider, id, tenant), do: impl().fetch_checkout(provider, id, tenant)
  def refund(provider, id, tenant), do: impl().refund(provider, id, tenant)
end
`;

const mishka_gateway = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway.MishkaPay do
  @moduledoc """
  Gateway adapter over mishka_pay. Keys come from \`${Web}.Payments.Keys\` for each tenant (the
  master account); mishka_pay adds providers beyond Stripe and PayPal as its own plugins.
  """
  @behaviour ${Web}.Payments.Gateway

  @impl true
  def providers, do: MishkaPay.Application.plugins() |> Enum.map(&provider_id/1)

  defp provider_id(MishkaPay.Providers.Stripe), do: "stripe"
  defp provider_id(MishkaPay.Providers.PayPal), do: "paypal"
  defp provider_id(module), do: module |> Module.split() |> List.last() |> Macro.underscore()

  @impl true
  def checkout(%{mode: mode} = request) do
    request
    |> checkout_attrs(mode)
    |> MishkaPay.checkout()
    |> case do
      {:ok, checkout} -> {:ok, %{id: checkout.id, url: checkout.url}}
      error -> error
    end
  end

  defp checkout_attrs(request, :subscription),
    do:
      request
      |> checkout_attrs(:payment)
      |> Map.merge(%{mode: :subscription, trial_days: positive(request.trial_days)})
      |> update_in([:items, Access.at(0)], &Map.merge(&1, interval_item(request)))

  defp checkout_attrs(request, :payment) do
    %{
      provider: request.provider,
      tenant: request.tenant,
      reference: request.reference,
      success_url: request.success_url,
      cancel_url: request.cancel_url,
      customer: customer(request.customer_email),
      items: [
        %{
          name: request.name,
          amount: %{amount: Decimal.to_string(request.amount), currency: request.currency}
        }
      ]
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
    with {:ok, checkout} <- MishkaPay.fetch_checkout(provider, id, tenant) do
      {:ok,
       %{
         status: status(checkout.status),
         payment_id: Map.get(checkout, :payment_id),
         subscription_id: Map.get(checkout, :subscription_id)
       }}
    end
  end

  defp status(status) when status in [:complete, :paid, :succeeded], do: "paid"
  defp status(:expired), do: "canceled"
  defp status(:failed), do: "failed"
  defp status(_open), do: "pending"

  @impl true
  def refund(provider, payment_id, tenant) do
    case MishkaPay.refund(%{provider: provider, payment_id: payment_id, tenant: tenant}) do
      {:ok, _refund} -> :ok
      error -> error
    end
  end
end
`;

// Tests and dev without keys: answers every call locally, records checkouts in the test process
const fake_gateway = ({ Web, AuthApp }: PaymentsAppData) => `defmodule ${Web}.Payments.Gateway.Fake do
  @moduledoc """
  A gateway that charges nothing: checkouts open at a local URL and complete when
  \`complete/1\` marks them paid. Set it in config/test.exs, or in dev before keys exist:

      config :${AuthApp}, :payments_gateway, ${Web}.Payments.Gateway.Fake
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
        {:ok, %{id: id, url: "https://checkout.invalid/" <> id}}

      false ->
        {:error, :unknown_provider}
    end
  end

  @impl true
  def fetch_checkout(_provider, id, _tenant) do
    case get(id) do
      nil -> {:error, :not_found}
      %{request: _request} = checkout -> {:ok, Map.delete(checkout, :request)}
    end
  end

  @impl true
  def refund(_provider, _payment_id, _tenant), do: :ok

  @doc "Marks a fake checkout paid, as the provider would once the buyer pays"
  def complete(id) do
    %{request: request} = checkout = get(id)
    subscription = if request.mode == :subscription, do: "fake_sub_" <> id
    put(id, %{checkout | status: "paid", payment_id: "fake_pi_" <> id, subscription_id: subscription})
  end

  @doc "The last checkout request sent, for assertions"
  def last_request do
    table()
    |> :ets.tab2list()
    |> Enum.max_by(fn {id, _checkout} -> id end, fn -> {nil, nil} end)
    |> then(fn {_id, checkout} -> checkout && checkout.request end)
  end

  defp put(id, checkout), do: :ets.insert(table(), {id, checkout})

  defp get(id) do
    case :ets.lookup(table(), id) do
      [{^id, checkout}] -> checkout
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

// mishka_pay reads keys from a plugin per provider and tenant. Every tenant shares the project's keys
// (config/<env>/external_service_keys/payments.exs, Infisical, or STRIPE_SECRET_KEY style env vars)
const keys = ({ Web, AuthApp }: PaymentsAppData) => `defmodule ${Web}.Payments.Keys do
  @moduledoc """
  Payment keys per provider and tenant (a master account id). Every tenant shares the project's
  keys, resolved at boot into \`config :${AuthApp}, :payments\` from
  config/<env>/external_service_keys/payments.exs, Infisical, or env vars (STRIPE_SECRET_KEY,
  PAYPAL_CLIENT_ID...). Answer per tenant here to give each master account its own.
  A provider whose secret is blank answers nil, so mishka_pay reports MissingCredentials.
  """
  use MishkaPay.Credentials

  @impl MishkaPay.Credentials
  def credentials("stripe", _tenant) do
    stripe = group(:stripe)

    keys(%{
      secret_key: stripe[:secret_key],
      publishable_key: stripe[:publishable_key],
      webhook_secret: stripe[:webhook_secret],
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
    :${AuthApp}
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

// Webhooks only say something changed; the listener reads the checkout again before marking a payment
const listener = ({ Web }: PaymentsAppData) => `defmodule ${Web}.Payments.WebhookListener do
  @moduledoc "Updates a payment when its provider reports the checkout changed"
  use MishkaInstaller.Event.Hook, event: "mishka_pay:webhook:received"

  @impl true
  def call(%{event: %{provider: provider} = event} = state) do
    ids = Enum.reject([event.object_id, event.payment_id, event.subscription_id], &is_nil/1)

    case ${Web}.Payments.sync_provider_ids(provider, ids) do
      {:ok, _payments} -> {:reply, state}
      {:error, reason} -> {:reply, %{state | failed: inspect(reason)}}
    end
  end

  def call(state), do: {:reply, state}
end
`;

const gen_payments_gateway = async (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data;
  const gatewayDir = `${dir}/gateway`;
  const fake = fake_gateway(data);
  return Promise.all([
    generateFile({ dir, filename: "gateway.ex", content: gateway(data) }, "gen_payments_gateway"),
    generateFile({ dir: gatewayDir, filename: "mishka_pay.ex", content: mishka_gateway(data) }, "gen_payments_gateway"),
    generateFile({ dir: gatewayDir, filename: "fake.ex", content: fake }, "gen_payments_gateway"),
    generateFile({ dir, filename: "keys.ex", content: keys(data) }, "gen_payments_gateway"),
    generateFile({ dir, filename: "webhook_listener.ex", content: listener(data) }, "gen_payments_gateway"),
  ]).then((files) => files.flat());
};

export { gen_payments_gateway };
