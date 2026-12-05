import { join } from "@/utils/path";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const context = ({ Web, Repo }: PaymentsAppData) => `defmodule ${Web}.Payments do
  @moduledoc """
  Subscription and purchase plans, and the payments that buy them, per account.

  Tenancy follows the account tree: a plan with no account is offered to every account; an
  account's plan is offered to it and every subaccount below it. Payment keys belong to the master
  (root) account, which is the tenant mishka_pay sees. A user may buy for, or add plans to, an
  account they own or that sits below one they own.
  """
  import Ecto.Query

  alias ${Web}.Accounts.{Account, User}
  alias ${Web}.Payments.{Gateway, Payment, PurchasePlan, SubscriptionPlan}
  alias ${Repo}, as: Repo

  @plans %{"subscription" => SubscriptionPlan, "purchase" => PurchasePlan}

  ## Account tree

  @doc "The account and its ancestors, nearest first"
  def account_chain(nil), do: []

  def account_chain(account_id) do
    account_id
    |> Stream.unfold(fn
      nil -> nil
      id -> with %Account{parent_account_id: parent} <- Repo.get(Account, id), do: {id, parent}
    end)
    |> Enum.to_list()
  end

  @doc "The master (root) account id, the tenant payment keys belong to"
  def tenant(account_id), do: account_id |> account_chain() |> List.last()

  @doc "true when the user owns the account or one of its ancestors"
  def can_manage?(%User{id: user_id}, account_id) do
    chain = account_chain(account_id)
    chain != [] and Repo.exists?(from a in Account, where: a.id in ^chain and a.owner_id == ^user_id)
  end

  def can_manage?(_user, _account_id), do: false

  ## Plans

  def list_subscription_plans(account_id), do: list_plans(SubscriptionPlan, account_id)
  def list_purchase_plans(account_id), do: list_plans(PurchasePlan, account_id)

  defp list_plans(schema, account_id) do
    chain = account_chain(account_id)

    schema
    |> where([p], p.active and (is_nil(p.account_id) or p.account_id in ^chain))
    |> order_by([p], asc: p.price, asc: p.name)
    |> Repo.all()
  end

  def get_plan(kind, id) when is_map_key(@plans, kind), do: Repo.get(@plans[kind], id)
  def get_plan(_kind, _id), do: nil

  @doc "The plan when the account may buy it: global, or owned by the account or an ancestor"
  def offered_plan(kind, id, account_id) do
    with %{active: true, account_id: owner} = plan <- get_plan(kind, id),
         true <- is_nil(owner) or owner in account_chain(account_id) do
      plan
    else
      _ -> nil
    end
  end

  def create_subscription_plan(attrs), do: %SubscriptionPlan{} |> SubscriptionPlan.changeset(attrs) |> Repo.insert()
  def create_purchase_plan(attrs), do: %PurchasePlan{} |> PurchasePlan.changeset(attrs) |> Repo.insert()

  def create_plan("subscription", attrs), do: create_subscription_plan(attrs)
  def create_plan("purchase", attrs), do: create_purchase_plan(attrs)
  def create_plan(_kind, _attrs), do: {:error, :unknown_plan_kind}

  def update_plan(%{__struct__: schema} = plan, attrs), do: plan |> schema.changeset(attrs) |> Repo.update()

  ## Payments

  def list_payments(account_id),
    do: Payment |> where(account_id: ^account_id) |> order_by(desc: :inserted_at) |> Repo.all()

  def get_payment(id), do: Repo.get(Payment, id)

  @doc """
  Opens a checkout for a plan: records a pending payment, asks the gateway for the provider's page
  and stores where to send the buyer.
  """
  def checkout(%User{} = user, %{"account_id" => account_id, "plan_kind" => kind, "plan_id" => plan_id} = params) do
    provider = Map.get(params, "provider", "stripe")

    with {:manage, true} <- {:manage, can_manage?(user, account_id)},
         {:plan, %{} = plan} <- {:plan, offered_plan(kind, plan_id, account_id)},
         {:provider, true} <- {:provider, provider in Gateway.providers()},
         {:ok, payment} <- create_payment(user, account_id, kind, plan, provider),
         {:ok, checkout} <- Gateway.checkout(checkout_request(payment, plan, user, params)) do
      payment
      |> Payment.provider_changeset(%{checkout_id: checkout.id, checkout_url: checkout.url})
      |> Repo.update()
    else
      {:manage, false} -> {:error, :forbidden}
      {:plan, nil} -> {:error, :plan_not_found}
      {:provider, false} -> {:error, :unknown_provider}
      error -> error
    end
  end

  def checkout(_user, _params), do: {:error, :bad_request}

  defp create_payment(user, account_id, kind, plan, provider) do
    %Payment{}
    |> Payment.create_changeset(%{
      plan_kind: kind,
      plan_id: plan.id,
      provider: provider,
      amount: plan.price,
      currency: plan.currency,
      account_id: account_id,
      user_id: user.id
    })
    |> Repo.insert()
  end

  defp checkout_request(payment, plan, user, params) do
    %{
      provider: payment.provider,
      tenant: tenant(payment.account_id),
      mode: if(payment.plan_kind == "subscription", do: :subscription, else: :payment),
      reference: payment.id,
      name: plan.name,
      description: plan.description,
      amount: plan.price,
      currency: plan.currency,
      interval: Map.get(plan, :interval),
      interval_count: Map.get(plan, :interval_count),
      trial_days: Map.get(plan, :trial_days),
      success_url: Map.get(params, "success_url", return_url(params, "success")),
      cancel_url: Map.get(params, "cancel_url", return_url(params, "cancel")),
      customer_email: user.email
    }
  end

  # Back to the UI that asked (the controller sets "origin"), as auth emails link to it
  defp return_url(params, result) do
    origin = Map.get_lazy(params, "origin", &${Web}.Endpoint.url/0)
    "#{origin}/?payment=#{result}&checkout_id={CHECKOUT_SESSION_ID}"
  end

  @doc "Reads a payment's checkout again from its provider and stores the status it reports"
  def sync_payment(%Payment{checkout_id: nil} = payment), do: {:ok, payment}

  def sync_payment(%Payment{} = payment) do
    with {:ok, status} <- Gateway.fetch_checkout(payment.provider, payment.checkout_id, tenant(payment.account_id)) do
      payment
      |> Payment.provider_changeset(%{
        status: status.status,
        provider_payment_id: status.payment_id || payment.provider_payment_id,
        provider_subscription_id: status.subscription_id || payment.provider_subscription_id
      })
      |> Repo.update()
    end
  end

  def sync_payment(id) when is_binary(id) do
    case get_payment(id) do
      nil -> {:error, :not_found}
      payment -> sync_payment(payment)
    end
  end

  @doc "Syncs every payment a webhook's ids (checkout, payment or subscription) point at"
  def sync_provider_ids(_provider, []), do: {:ok, []}

  def sync_provider_ids(provider, ids) do
    Payment
    |> where([p], p.provider == ^provider)
    |> where([p], p.checkout_id in ^ids or p.provider_payment_id in ^ids or p.provider_subscription_id in ^ids)
    |> Repo.all()
    |> Enum.map(&sync_payment/1)
    |> Enum.split_with(&match?({:ok, _}, &1))
    |> case do
      {synced, []} -> {:ok, Enum.map(synced, &elem(&1, 1))}
      {_synced, [error | _]} -> error
    end
  end

  @doc "Refunds a paid purchase through its provider"
  def refund(%Payment{status: "paid", provider_payment_id: pi} = payment) when is_binary(pi) do
    with :ok <- Gateway.refund(payment.provider, pi, tenant(payment.account_id)) do
      payment |> Payment.provider_changeset(%{status: "refunded"}) |> Repo.update()
    end
  end

  def refund(_payment), do: {:error, :not_refundable}

  @doc "true when the account, or an account above it, has a paid subscription to the plan"
  def subscribed?(account_id, plan_id) do
    chain = account_chain(account_id)

    Repo.exists?(
      from p in Payment,
        where: p.account_id in ^chain and p.plan_kind == "subscription" and p.plan_id == ^plan_id and p.status == "paid"
    )
  end
end
`;

const gen_payments_context = async (data: PaymentsAppData) =>
  generateFile(
    { dir: join(data.PaymentsDir, ".."), filename: "payments.ex", content: context(data) },
    "gen_payments_context"
  );

export { gen_payments_context };
