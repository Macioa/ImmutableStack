/**
 * Writes what happens to a subscription: switching, canceling and following its members, and who may ask.
 *
 * @module generators/add_payments/gen_payments_subscriptions
 * @example
 * ```ts
 * import { gen_payments_subscriptions } from "@/generators/add_payments/gen_payments_subscriptions";
 * gen_payments_subscriptions(paymentsAppData(appData));
 * ```
 */
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const access = ({ Web, AuthWeb, AuthRepo }: PaymentsAppData) => `defmodule ${Web}.Payments.Access do
  @moduledoc """
  Who may see and change an account's billing. Its owner and account admins, there or above it,
  manage it; every member may see what covers it. Plans belong to the app's admins, so nobody
  sets the price they pay.

  ## Examples

      ${Web}.Payments.Access.manage?(user, account_id)
      ${Web}.Payments.Access.manage_plans?(user)
  """
  import Ecto.Query

  alias ${AuthWeb}.{Accounts, Admin}
  alias ${AuthWeb}.Accounts.{Account, Offers, User}
  alias ${Web}.Payments

  alias ${AuthRepo}, as: AuthRepo

  @doc "true when the user owns or administers the account, there or from above"
  def manage?(%User{} = user, account_id),
    do: owner?(user, Payments.account_chain(account_id)) or Offers.admin?(user, account_id)

  def manage?(_user, _account_id), do: false

  @doc "true when the user is a member of the account, or manages it"
  def view?(%User{} = user, account_id),
    do: manage?(user, account_id) or Accounts.account_member?(account_id, user)

  def view?(_user, _account_id), do: false

  @doc "true when the user is one of the app's admins, who add and retire plans"
  def manage_plans?(%User{} = user), do: Admin.admin?(user)
  def manage_plans?(_user), do: false

  defp owner?(%User{id: user_id}, chain),
    do: AuthRepo.exists?(from a in Account, where: a.id in ^chain and a.owner_id == ^user_id)
end
`;

const members = ({
  Web,
  AuthWeb,
  AuthRepo,
}: PaymentsAppData) => `defmodule ${Web}.Payments.Members do
  @moduledoc """
  How many people a plan is billed for. They are counted in the auth database each time, never
  added up or down, so a missed event cannot leave the count wrong.

  ## Examples

      ${Web}.Payments.Members.count(account_id, "subtree")
      ${Web}.Payments.Members.quantity(plan, account_id)
  """
  import Ecto.Query

  alias ${AuthWeb}.Accounts
  alias ${AuthWeb}.Accounts.{Account, AccountMember}

  alias ${AuthRepo}, as: AuthRepo

  @doc "The quantity a plan is sold in to the account: its members, or 1 for a flat price"
  def quantity(%{pricing: "per_member", coverage: coverage}, account_id),
    do: count(account_id, coverage)

  def quantity(_flat_plan, _account_id), do: 1

  @doc "How many people the coverage holds, at least 1"
  def count(account_id, coverage),
    do: account_id |> people(coverage) |> length() |> max(1)

  @doc "Each person's id once: the account's owner and members, and with subtree its subaccounts' too"
  def people(account_id, coverage) do
    ids = covered(account_id, coverage)
    members = AuthRepo.all(from m in AccountMember, where: m.account_id in ^ids, select: m.user_id)

    owners =
      AuthRepo.all(
        from a in Account, where: a.id in ^ids and not is_nil(a.owner_id), select: a.owner_id
      )

    Enum.uniq(members ++ owners)
  end

  defp covered(account_id, "subtree"), do: [account_id | Accounts.descendant_ids(account_id)]
  defp covered(account_id, _self), do: [account_id]
end
`;

const subscriptions = ({
  Web,
  Repo,
  AuthWeb,
  AuthRepo,
}: PaymentsAppData) => `defmodule ${Web}.Payments.Subscriptions do
  @moduledoc """
  One subscription per account, and what can happen to it: switch plan, cancel, take the cancel
  back, and follow the number of members.

    * Switching starts a new period today. The unused time already paid for comes off the new
      plan's first bill, and more credit than that comes off later bills.
    * A provider that cannot switch (PayPal) sells the new plan as a new subscription. Once it is
      paid, the old one ends and its unused time is refunded.
    * Canceling stops the next bill. The account keeps its plan until the paid period ends, also
      where the provider ends the subscription at once: the period end is kept here.
    * Adding or removing members changes a per_member plan's next bill.

  ## Examples

      ${Web}.Payments.Subscriptions.preview(user, %{"account_id" => id, "plan_id" => plan_id})
      ${Web}.Payments.Subscriptions.switch(user, %{"account_id" => id, "plan_id" => plan_id})
      ${Web}.Payments.Subscriptions.cancel(user, account_id)

  A subscription with a credit_due is closed: another took its place, and only that credit is left
  to pay back. The credit is written down before the provider is asked, and \`reconcile_all/0\`
  retries what a provider refused.

  A trial has nothing to give back, so a switch keeps it going. A charge that was refunded is not
  credited again. An account has one open checkout (\`${Web}.Payments.OpenCheckout\`). Should two
  be paid all the same, opened before that rule or outside the app, the later one is closed and
  refunded whole.
  """
  import Ecto.Query

  require Logger

  alias ${AuthWeb}.Accounts.Account
  alias ${Web}.Payments

  alias ${Web}.Payments.{
    Access,
    BillingAccount,
    Bills,
    Gateway,
    Limits,
    Members,
    OpenCheckout,
    ProviderIds,
    Subscription
  }

  alias ${AuthRepo}, as: AuthRepo
  alias ${Repo}, as: Repo

  @started ~w(active trialing)
  @overdue ~w(past_due unpaid paused)
  @running @started ++ @overdue

  @doc "Limits a query to subscriptions that give access now: started ones, and canceled ones until their paid period ends"
  def giving_access(query) do
    now = DateTime.utc_now()

    from s in query,
      where: is_nil(s.credit_due),
      where:
        s.status == "active" or
          (s.status == "trialing" and (is_nil(s.trial_end) or s.trial_end > ^now)) or
          (s.status == "canceled" and s.cancel_at_period_end and s.current_period_end > ^now)
  end

  @doc "The account's own subscription, running or canceled with paid time left, or nil"
  def held(account_id) do
    now = DateTime.utc_now()

    rows =
      Repo.all(
        from s in Subscription,
          join: b in BillingAccount,
          on: b.id == s.billing_account_id,
          where: b.account_id == ^account_id and is_nil(s.credit_due),
          where:
            s.status in @running or
              (s.status == "canceled" and s.cancel_at_period_end and s.current_period_end > ^now),
          order_by: [desc: s.inserted_at],
          preload: :plan
      )

    Enum.find(rows, List.first(rows), &(&1.status != "canceled"))
  end

  @doc "The subscription the account goes by: its own, or one from above that covers it"
  def current(account_id),
    do: held(account_id) || account_id |> Payments.active_subscriptions() |> List.first()

  @doc """
  Whether a new subscription may start: {:ok, nil}, or {:ok, canceled} when it takes over from one
  that still has paid time left.
  """
  def startable(account_id, plan, provider) do
    cond do
      plan.pricing == "per_member" and not Gateway.changes_in_place?(provider) ->
        {:error, :per_member_unsupported}

      not Limits.fits?(plan, account_id) ->
        {:error, :too_many_members}

      true ->
        account_id |> held() |> replaceable()
    end
  end

  defp replaceable(nil), do: {:ok, nil}
  defp replaceable(%{status: "canceled"} = held), do: {:ok, held}
  defp replaceable(_running), do: {:error, :already_subscribed}

  @doc """
  What switching to a plan would cost: the credit for unused time, today's charge, and the next
  bill with its date. credit_as is "first_bill" when the credit is taken off today's charge, or
  "refund" when it is paid back after it.
  """
  def preview(user, params) do
    with {:ok, held, plan} <- switch_of(user, params) do
      if in_place?(held), do: preview_in_place(held, plan), else: preview_new(held, plan, params)
    end
  end

  defp preview_in_place(held, plan) do
    with {:ok, change} <- change(held, plan),
         price = Decimal.mult(plan.price, change.quantity),
         {:ok, costs} <- costs(change, price) do
      starts = if change.bill == :none, do: held.current_period_end, else: next_period(plan)

      {:ok,
       Map.merge(costs, %{
         credit_as: "first_bill",
         next_bill_at: starts,
         currency: plan.currency,
         quantity: change.quantity
       })}
    end
  end

  defp costs(%{bill: :none}, price),
    do: {:ok, %{credit: Decimal.new(0), charge_today: Decimal.new(0), next_bill: price}}

  defp costs(change, price) do
    with {:ok, %{total: total, charge_today: today}} <- Gateway.preview_change(change) do
      {:ok,
       %{
         credit: price |> Decimal.sub(total) |> Decimal.max(0),
         charge_today: today,
         next_bill: total |> Decimal.min(0) |> Decimal.add(price) |> Decimal.max(0)
       }}
    end
  end

  defp preview_new(held, plan, %{"account_id" => account_id}) do
    quantity = Members.quantity(plan, account_id)
    price = Decimal.mult(plan.price, quantity)

    {:ok,
     %{
       credit: Bills.unused(held),
       credit_as: "refund",
       charge_today: price,
       next_bill: price,
       next_bill_at: next_period(plan),
       currency: plan.currency,
       quantity: quantity
     }}
  end

  defp next_period(%{interval: interval, interval_count: count}),
    do: DateTime.utc_now(:second) |> DateTime.shift([{String.to_existing_atom(interval), count}])

  @doc """
  Switches the account's plan. Answers the subscription; its payment is nil when the switch is
  done, or a checkout for the buyer to approve when the provider sells the plan anew.
  """
  def switch(user, params) do
    with {:ok, held, plan} <- switch_of(user, params) do
      if in_place?(held), do: switch_in_place(held, plan), else: buy_again(user, held, plan, params)
    end
  end

  defp switch_in_place(held, plan) do
    with {:ok, change} <- change(held, plan),
         {:ok, state} <- Gateway.change_subscription(change),
         {:ok, subscription} <- store(%{held | plan: plan}, state) do
      _bills_also_come_by_webhook = Bills.sync(subscription)
      {:ok, %{subscription: with_plan(subscription), payment: nil}}
    end
  end

  defp buy_again(user, held, plan, params) do
    order = %{kind: "subscription", plan: plan, provider: held.provider, replaces: held}

    with {:ok, payment} <- Payments.open_checkout(user, order, params),
         do: {:ok, %{subscription: held, payment: payment}}
  end

  defp switch_of(user, %{"account_id" => account_id, "plan_id" => plan_id}) do
    with true <- Access.manage?(user, account_id) || {:error, :forbidden},
         {:ok, _open} <- OpenCheckout.refresh(account_id),
         %{} = plan <-
           Payments.offered_plan("subscription", plan_id, account_id) || {:error, :plan_not_found},
         %{} = held <- held(account_id) || {:error, :no_subscription},
         :ok <- switchable(held, plan),
         true <- Limits.fits?(plan, account_id) || {:error, :too_many_members} do
      {:ok, held, plan}
    end
  end

  defp switch_of(_user, _params), do: {:error, :bad_request}

  defp switchable(held, plan) do
    cond do
      held.status in @overdue -> {:error, :payment_overdue}
      held.plan_id == plan.id and held.status != "canceled" -> {:error, :same_plan}
      held.plan.currency != plan.currency -> {:error, :other_currency}
      plan.pricing == "per_member" and not in_place?(held) -> {:error, :per_member_unsupported}
      true -> :ok
    end
  end

  defp in_place?(%{status: status, provider: provider}),
    do: status != "canceled" and Gateway.changes_in_place?(provider)

  defp change(%{provider: provider, tenant_id: tenant} = held, plan) do
    with {:ok, price_id} <- ProviderIds.price(plan, provider, tenant) do
      quantity = Members.quantity(plan, Payments.account_id(held.billing_account_id))
      {:ok, held |> change_to(quantity, bill_for(held)) |> Map.put(:price_id, price_id)}
    end
  end

  defp change_to(subscription, quantity, bill) do
    %{
      provider: subscription.provider,
      tenant: subscription.tenant_id,
      subscription_id: subscription.provider_subscription_id,
      price_id: nil,
      quantity: quantity,
      bill: bill
    }
  end

  defp bill_for(%{status: "trialing"}), do: :none

  defp bill_for(held) do
    case Bills.last_charge(held) do
      %{status: "refunded"} -> :full
      _paid -> :now
    end
  end

  @doc "Cancels the account's subscription; it stays until the period already paid for ends"
  def cancel(user, account_id) do
    with {:ok, held} <- managed(user, account_id), do: cancel(held)
  end

  @doc "Cancels a subscription, with its paid period. One already canceled is answered as it is"
  def cancel(%Subscription{provider_subscription_id: nil}), do: {:error, :not_started}

  def cancel(%Subscription{cancel_at_period_end: true} = subscription),
    do: {:ok, with_plan(subscription)}

  def cancel(%Subscription{provider: provider, provider_subscription_id: id} = subscription) do
    with {:ok, state} <- Gateway.cancel_subscription(provider, id, subscription.tenant_id),
         {:ok, subscription} <- store(subscription, state),
         do: {:ok, with_plan(subscription)}
  end

  @doc "Takes back a cancel before the period ends, where the provider kept the subscription"
  def resume(user, account_id) do
    with {:ok, held} <- managed(user, account_id),
         :ok <- resumable(held),
         {:ok, state} <-
           Gateway.resume_subscription(
             held.provider,
             held.provider_subscription_id,
             held.tenant_id
           ),
         {:ok, subscription} <- store(held, state),
         do: {:ok, with_plan(subscription)}
  end

  defp resumable(%{status: "canceled"}), do: {:error, :already_ended}
  defp resumable(%{cancel_at_period_end: false}), do: {:error, :not_canceled}
  defp resumable(_canceling), do: :ok

  defp managed(user, account_id) do
    with true <- Access.manage?(user, account_id) || {:error, :forbidden},
         %{} = held <- held(account_id) || {:error, :no_subscription},
         do: {:ok, held}
  end

  @doc "Reads a subscription and its bills again from its provider, and settles what it took over from"
  def sync(%Subscription{provider_subscription_id: nil} = subscription), do: {:ok, subscription}

  def sync(%Subscription{provider: provider, provider_subscription_id: id} = before) do
    with {:ok, state} <- Gateway.fetch_subscription(provider, id, before.tenant_id),
         {:ok, subscription} <- store(before, state),
         {:ok, subscription} <- Bills.sync(subscription),
         {:ok, _settled} <- settle(before, subscription) do
      {:ok, Repo.get!(Subscription, before.id)}
    end
  end

  defp store(%{billing_account_id: billing_id, provider: provider} = subscription, state) do
    %{plan: plan} = Repo.preload(subscription, :plan)
    ProviderIds.keep_customer(billing_id, provider, subscription.tenant_id, state.customer_id)

    attrs =
      state
      |> Map.put(:plan_id, ProviderIds.plan_id(plan, state.price_id))
      |> known_dates(subscription)

    Subscription |> Repo.get!(subscription.id) |> Subscription.changeset(attrs) |> Repo.update()
  end

  defp known_dates(state, %{credit_due: nil}) do
    Map.reject(state, fn {key, value} ->
      key in [:current_period_start, :current_period_end] and is_nil(value)
    end)
  end

  defp known_dates(state, _closed),
    do: Map.drop(state, [:current_period_start, :current_period_end, :cancel_at_period_end])

  defp with_plan(subscription), do: Repo.preload(subscription, :plan, force: true)

  defp settle(before, %{status: status} = subscription) when status in @started do
    with {:ok, _old} <- close_replaced(subscription),
         do: close_second(before, subscription)
  end

  defp settle(_before, subscription), do: {:ok, subscription}

  defp close_replaced(%{replaces_id: nil} = subscription), do: {:ok, subscription}
  defp close_replaced(%{replaces_id: id}), do: Subscription |> Repo.get!(id) |> close(&Bills.unused/1)

  defp close_second(%{status: status}, subscription)
       when status in ~w(incomplete incomplete_expired) do
    case others_running(subscription) do
      [] -> {:ok, subscription}
      others -> [subscription | others] |> newest() |> close(&Bills.paid/1)
    end
  end

  defp close_second(_started_before, subscription), do: {:ok, subscription}

  defp newest(subscriptions),
    do: Enum.max_by(subscriptions, &{DateTime.to_unix(&1.inserted_at), &1.id})

  defp others_running(%{id: id, billing_account_id: billing_id}) do
    Repo.all(
      from s in Subscription,
        where: s.billing_account_id == ^billing_id and s.id != ^id,
        where: s.status in @running and is_nil(s.credit_due)
    )
  end

  defp close(%{credit_due: nil} = subscription, credit) do
    with {:ok, subscription} <- Bills.sync(subscription) do
      set = [
        credit_due: credit.(subscription),
        current_period_end: DateTime.utc_now(:second),
        cancel_at_period_end: false
      ]

      Repo.update_all(from(s in Subscription, where: s.id == ^subscription.id and is_nil(s.credit_due)), set: set)
      Subscription |> Repo.get!(subscription.id) |> finish_or_retry_later()
    end
  end

  defp close(closed, _credit), do: finish_or_retry_later(closed)

  defp finish_or_retry_later(subscription) do
    with {:error, reason} <- finish_closing(subscription) do
      Logger.warning("A replaced subscription is not settled yet: #{inspect(reason)}")
      {:ok, subscription}
    end
  end

  defp finish_closing(subscription) do
    with {:ok, subscription} <- end_now(subscription), do: Bills.pay_back(subscription)
  end

  defp end_now(%{status: "canceled"} = subscription), do: {:ok, subscription}

  defp end_now(%{provider: provider, provider_subscription_id: id, tenant_id: tenant} = subscription) do
    with {:ok, state} <- Gateway.end_subscription(provider, id, tenant),
         do: store(subscription, state)
  end

  @doc "Checks every subscription: members counted, credits paid back, deleted accounts canceled"
  def reconcile_all do
    owed =
      from s in Subscription,
        where: not is_nil(s.credit_due),
        where: s.status != "canceled" or (is_nil(s.credit_paid_at) and s.credit_due > 0)

    Enum.map(Repo.all(owed), &retry_closing/1) ++ Enum.map(Repo.all(running()), &reconcile/1)
  end

  defp retry_closing(subscription) do
    with {:ok, subscription} <- Bills.sync(subscription), do: finish_closing(subscription)
  end

  @doc "Checks the subscriptions that cover these accounts, after their members changed"
  def reconcile_accounts(account_ids) do
    covering = account_ids |> Enum.flat_map(&[&1 | Payments.account_chain(&1)]) |> Enum.uniq()
    running() |> where([_s, b], b.account_id in ^covering) |> Repo.all() |> Enum.map(&reconcile/1)
  end

  defp running do
    from s in Subscription,
      join: b in BillingAccount,
      on: b.id == s.billing_account_id,
      where: s.status in @running and is_nil(s.credit_due),
      preload: [:plan, billing_account: b]
  end

  defp reconcile(%{billing_account: %{account_id: account_id}, plan: plan} = subscription) do
    case AuthRepo.exists?(from a in Account, where: a.id == ^account_id) do
      true -> follow_members(subscription, Members.quantity(plan, account_id))
      false -> cancel(subscription)
    end
  end

  defp follow_members(%{plan: %{pricing: "flat"}} = subscription, _count), do: {:ok, subscription}
  defp follow_members(%{quantity: count} = subscription, count), do: {:ok, subscription}

  defp follow_members(%{status: status} = subscription, count) do
    bill = if status == "trialing", do: :none, else: :next_bill

    with {:ok, state} <- subscription |> change_to(count, bill) |> Gateway.change_subscription(),
         do: store(subscription, state)
  end
end
`;

const member_billing = ({
  Web,
  BillingApp,
  AuthWeb,
  AppNameCamel,
}: PaymentsAppData) => `defmodule ${Web}.Payments.MemberBilling do
  @moduledoc """
  Keeps per_member subscriptions in step with their accounts. The auth app announces accounts whose
  members changed; those are checked at once, and everything is checked again every 15 minutes, for
  announcements that never arrived and providers that refused. A failure is logged and left for the
  next check, so it never stops the app.

  Off in tests, where a test calls \`${Web}.Payments.Subscriptions\` itself:

      config :${BillingApp}, :member_billing, false

  ## Examples

      {:ok, _pid} = ${Web}.Payments.MemberBilling.start_link([])

  The topic is the one \`${AuthWeb}.Accounts\` announces on.
  """
  use GenServer

  require Logger

  alias ${Web}.Payments.Subscriptions
  alias Phoenix.PubSub

  @topic "auth:account_members"
  @recheck_every :timer.minutes(15)

  @doc "Starts the listener, unless config turns it off"
  def start_link(_opts), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @impl true
  def init(_arg) do
    if Application.get_env(:${BillingApp}, :member_billing, true), do: listen(), else: :ignore
  end

  defp listen do
    :ok = PubSub.subscribe(${AppNameCamel}.PubSub, @topic)
    {:ok, _timer} = :timer.send_interval(@recheck_every, :recheck)
    {:ok, nil}
  end

  @impl true
  def handle_info({:account_members_changed, account_ids}, state) do
    check(fn -> Subscriptions.reconcile_accounts(account_ids) end)
    {:noreply, state}
  end

  def handle_info(:recheck, state) do
    check(&Subscriptions.reconcile_all/0)
    {:noreply, state}
  end

  defp check(reconcile) do
    for {:error, reason} <- reconcile.(),
        do: Logger.warning("A subscription could not be updated: #{inspect(reason)}")
  rescue
    error -> Logger.error("Subscriptions could not be checked: #{Exception.message(error)}")
  end
end
`;

const gen_payments_subscriptions = async (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data,
    files: [string, (d: PaymentsAppData) => string][] = [
      ["access.ex", access],
      ["members.ex", members],
      ["subscriptions.ex", subscriptions],
      ["member_billing.ex", member_billing],
    ];
  return Promise.all(
    files.map(([filename, content]) =>
      generateFile({ dir, filename, content: content(data) }, "gen_payments_subscriptions"),
    ),
  ).then((all) => all.flat());
};

export { gen_payments_subscriptions };
