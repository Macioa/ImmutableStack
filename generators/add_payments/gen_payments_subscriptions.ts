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

const members = ({ Web, AuthWeb }: PaymentsAppData) => `defmodule ${Web}.Payments.Members do
  @moduledoc """
  How many people a plan is billed for. They are counted in the auth database each time, never
  added up or down, so a missed event cannot leave the count wrong.

  ## Examples

      ${Web}.Payments.Members.count(account_id, "subtree")
      ${Web}.Payments.Members.quantity(plan, account_id)
  """
  alias ${AuthWeb}.Accounts

  @doc "The quantity a plan is sold in to the account: its members, or 1 for a flat price"
  def quantity(%{pricing: "per_member", coverage: coverage}, account_id),
    do: count(account_id, coverage)

  def quantity(_flat_plan, _account_id), do: 1

  @doc "How many people the coverage holds, at least 1"
  def count(account_id, coverage),
    do: account_id |> people(coverage) |> length() |> max(1)

  @doc "Each person's id once: the account's owner and members, and with subtree its subaccounts' too"
  def people(account_id, coverage), do: account_id |> covered(coverage) |> Accounts.people()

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
  retries what a provider refused. It also reads again what a lost webhook left behind: open pages,
  unpaid bills, periods that are over, and plans that took over from one still running.

  Before a switch the subscription is read from its provider, and an account switches once at a
  time, so two switches never charge twice.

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
  @not_started ~w(incomplete incomplete_expired)
  @switch_seconds 120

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
      not sold_per_member?(plan, provider) ->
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
    with {:ok, held} <- switching(user, params) do
      one_at_a_time(held, fn ->
        with {:ok, held, plan} <- switch_of(user, params), do: switch_to(user, held, plan, params)
      end)
    end
  end

  defp switch_to(user, held, plan, params) do
    if in_place?(held),
      do: switch_in_place(held, plan),
      else: buy_again(user, held, plan, params)
  end

  defp one_at_a_time(%{id: id}, switch) do
    now = DateTime.utc_now(:second)
    given_up = DateTime.add(now, -@switch_seconds)
    mine = from(s in Subscription, where: s.id == ^id)
    free = where(mine, [s], is_nil(s.switching_at) or s.switching_at < ^given_up)

    case Repo.update_all(free, set: [switching_at: now]) do
      {1, _} ->
        try do
          switch.()
        after
          Repo.update_all(mine, set: [switching_at: nil])
        end

      {0, _} ->
        {:error, :checkout_busy}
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

  defp switching(user, %{"account_id" => account_id, "plan_id" => _plan_id}) do
    with true <- Access.manage?(user, account_id) || {:error, :forbidden},
         {:ok, _open} <- OpenCheckout.refresh(account_id),
         %{} = held <- held(account_id) || {:error, :no_subscription},
         do: {:ok, held}
  end

  defp switching(_user, _params), do: {:error, :bad_request}

  # What the provider says now decides: a bill may have failed, or been refunded, unheard of
  defp switch_of(user, %{"account_id" => account_id, "plan_id" => plan_id} = params) do
    with {:ok, held} <- switching(user, params),
         {:ok, _read} <- sync(held),
         %{} = held <- held(account_id) || {:error, :no_subscription},
         %{} = plan <-
           Payments.offered_plan("subscription", plan_id, account_id) || {:error, :plan_not_found},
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
      sold_per_member?(plan, held.provider) -> :ok
      true -> {:error, :per_member_unsupported}
    end
  end

  defp sold_per_member?(%{pricing: pricing}, provider),
    do: pricing != "per_member" or Gateway.changes_in_place?(provider)

  defp in_place?(%{status: status, provider: provider}),
    do: status != "canceled" and Gateway.changes_in_place?(provider)

  defp change(%{provider: provider, tenant_id: tenant} = held, plan) do
    with {:ok, price_id} <- ProviderIds.price(plan, provider, tenant) do
      quantity = Members.quantity(plan, Payments.account_id(held.billing_account_id))
      {bill, credit} = bill_for(held)
      change = change_to(held, quantity, bill)
      {:ok, Map.merge(change, %{price_id: price_id, credit: credit})}
    end
  end

  defp change_to(subscription, quantity, bill) do
    %{
      provider: subscription.provider,
      tenant: subscription.tenant_id,
      subscription_id: subscription.provider_subscription_id,
      price_id: nil,
      quantity: quantity,
      bill: bill,
      credit: Decimal.new(0)
    }
  end

  # The provider credits a whole bill, so one refunded in part is credited here for what was kept
  defp bill_for(%{status: "trialing"}), do: {:none, Decimal.new(0)}

  defp bill_for(held) do
    case Bills.last_charge(held) do
      %{status: "refunded"} -> {:full, Decimal.new(0)}
      %{status: "partially_refunded"} -> {:full, Bills.unused(held)}
      _paid -> {:now, Decimal.new(0)}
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
         {:ok, bills} <- Bills.read(before),
         {:ok, subscription} <- keep(before, state, bills),
         {:ok, _settled} <- settle(before, subscription) do
      {:ok, Repo.get!(Subscription, before.id)}
    end
  end

  # A subscription counts as started only together with its bills, so whoever has to close it
  # knows what was paid
  defp keep(before, state, bills) do
    Repo.transaction(fn ->
      {:ok, subscription} = store(before, state)
      :ok = Bills.keep(subscription, bills)
      subscription
    end)
  end

  defp store(%{billing_account_id: billing_id, provider: provider} = subscription, state) do
    %{plan: plan} = Repo.preload(subscription, :plan)
    ProviderIds.keep_customer(billing_id, provider, subscription.tenant_id, state.customer_id)

    attrs =
      state
      |> Map.put(:plan_id, ProviderIds.plan_id(plan, state.price_id))
      |> known_dates()
      |> closed_dates(subscription)

    Subscription |> Repo.get!(subscription.id) |> Subscription.changeset(attrs) |> Repo.update()
  end

  defp known_dates(state) do
    Map.reject(state, fn {key, value} ->
      key in [:current_period_start, :current_period_end, :trial_end] and is_nil(value)
    end)
  end

  defp closed_dates(state, %{credit_due: nil}), do: state

  defp closed_dates(state, _closed),
    do: Map.drop(state, [:current_period_start, :current_period_end, :cancel_at_period_end])

  defp with_plan(subscription), do: Repo.preload(subscription, :plan, force: true)

  defp settle(before, %{status: status} = subscription) when status in @started do
    with {:ok, _old} <- close_replaced(subscription),
         {:ok, _closed} <- close_second(before, subscription),
         do: count_again(before, Repo.get!(Subscription, subscription.id))
  end

  defp settle(_before, subscription), do: {:ok, subscription}

  defp close_replaced(%{replaces_id: nil} = subscription), do: {:ok, subscription}
  defp close_replaced(%{replaces_id: id}) do
    with {:ok, replaced} <- Subscription |> Repo.get!(id) |> read_again(),
         do: close(replaced, &Bills.unused/1)
  end

  # It may have renewed since, or ended
  defp read_again(%{credit_due: nil} = subscription) do
    %{provider: provider, provider_subscription_id: id, tenant_id: tenant} = subscription

    with {:ok, state} <- Gateway.fetch_subscription(provider, id, tenant),
         {:ok, bills} <- Bills.read(subscription) do
      keep(subscription, state, bills)
    else
      {:error, %{status: 404}} -> {:ok, subscription}
      error -> error
    end
  end

  defp read_again(closed), do: {:ok, closed}

  defp close_second(%{status: status}, subscription) when status in @not_started do
    case others_running(subscription) do
      [] -> {:ok, subscription}
      others -> [subscription | others] |> newest() |> close(&Bills.paid/1)
    end
  end

  defp close_second(_started_before, subscription), do: {:ok, subscription}

  # Someone may have joined while the page was open
  defp count_again(%{status: status}, %{credit_due: nil} = subscription)
       when status in @not_started do
    subscription |> with_plan() |> follow_account() |> settled_later(subscription)
  end

  defp count_again(_started_before, subscription), do: {:ok, subscription}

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
    set = [
      credit_due: credit.(subscription),
      current_period_end: DateTime.utc_now(:second),
      cancel_at_period_end: false
    ]

    Repo.update_all(
      from(s in Subscription, where: s.id == ^subscription.id and is_nil(s.credit_due)),
      set: set
    )

    closed = Repo.get!(Subscription, subscription.id)
    closed |> finish_closing() |> settled_later(closed)
  end

  defp close(closed, _credit), do: closed |> finish_closing() |> settled_later(closed)

  defp settled_later({:error, reason}, subscription) do
    Logger.warning("A subscription is not settled yet: #{inspect(reason)}")
    {:ok, subscription}
  end

  defp settled_later(settled, _subscription), do: settled

  defp finish_closing(subscription) do
    with {:ok, subscription} <- end_now(subscription), do: Bills.pay_back(subscription)
  end

  defp end_now(%{status: "canceled"} = subscription), do: {:ok, subscription}

  defp end_now(%{provider: provider, provider_subscription_id: id, tenant_id: tenant} = subscription) do
    case Gateway.end_subscription(provider, id, tenant) do
      {:ok, state} -> store(subscription, state)
      refusal -> ended_already(subscription, refusal)
    end
  end

  # A provider refuses to end what has ended, and its answer can get lost
  defp ended_already(
         %{provider: provider, provider_subscription_id: id, tenant_id: tenant} = subscription,
         refusal
       ) do
    case Gateway.fetch_subscription(provider, id, tenant) do
      {:ok, %{status: "canceled"} = state} ->
        store(subscription, state)

      {:error, %{status: 404}} ->
        subscription |> Subscription.changeset(%{status: "canceled"}) |> Repo.update()

      _still_running ->
        refusal
    end
  end

  @doc """
  Checks every subscription: open pages and overdue ones read again, members counted, credits paid
  back, deleted accounts canceled
  """
  def reconcile_all do
    owed =
      from s in Subscription,
        where: not is_nil(s.credit_due),
        where: s.status != "canceled" or (is_nil(s.credit_paid_at) and s.credit_due > 0)

    Enum.map(OpenCheckout.account_ids(), &recheck_page/1) ++
      Enum.map(Repo.all(owed), &retry_closing/1) ++
      Enum.map(Repo.all(running()), &reconcile/1)
  end

  defp recheck_page(account_id) do
    if account?(account_id),
      do: OpenCheckout.refresh(account_id),
      else: OpenCheckout.close(account_id)
  end

  defp account?(id), do: AuthRepo.exists?(from(a in Account, where: a.id == ^id))

  defp retry_closing(subscription) do
    with {:ok, subscription} <- Bills.sync(subscription), do: finish_closing(subscription)
  end

  @doc "Checks the subscriptions that cover these accounts, after their members changed"
  def reconcile_accounts(account_ids) do
    covering = account_ids |> Enum.flat_map(&[&1 | Payments.account_chain(&1)]) |> Enum.uniq()
    covered = where(running(), [_s, b], b.account_id in ^covering)
    deleted = Enum.reject(account_ids, &account?/1)

    Enum.map(deleted, &OpenCheckout.close/1) ++ Enum.map(Repo.all(covered), &reconcile/1)
  end

  defp running do
    from s in Subscription,
      join: b in BillingAccount,
      on: b.id == s.billing_account_id,
      where: s.status in @running and is_nil(s.credit_due),
      preload: [:plan, billing_account: b]
  end

  defp reconcile(%{billing_account: %{account_id: account_id}} = subscription) do
    with {:ok, subscription} <- catch_up(subscription) do
      if account?(account_id),
        do: subscription |> with_plan() |> follow_account(),
        else: cancel(subscription)
    end
  end

  defp catch_up(subscription),
    do: if(behind?(subscription), do: sync(subscription), else: {:ok, subscription})

  defp behind?(%{status: status}) when status in @overdue, do: true
  defp behind?(%{current_period_end: nil}), do: true

  defp behind?(%{current_period_end: ends} = subscription),
    do: DateTime.before?(ends, DateTime.utc_now()) or replaced_runs?(subscription)

  defp replaced_runs?(%{replaces_id: nil}), do: false

  defp replaced_runs?(%{replaces_id: id}),
    do: Repo.exists?(from(s in Subscription, where: s.id == ^id and is_nil(s.credit_due)))

  defp follow_account(%{status: status, credit_due: nil} = subscription)
       when status in @running do
    %{plan: plan, billing_account_id: id} = subscription
    follow_members(subscription, Members.quantity(plan, Payments.account_id(id)))
  end

  defp follow_account(ended), do: {:ok, ended}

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
