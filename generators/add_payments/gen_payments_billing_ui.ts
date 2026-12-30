/**
 * Writes the Billing panel of the account window: the plan, its changes and the payments.
 *
 * @module generators/add_payments/gen_payments_billing_ui
 * @example
 * ```ts
 * import { gen_payments_billing_ui } from "@/generators/add_payments/gen_payments_billing_ui";
 * await gen_payments_billing_ui(paymentsAppData(appData));
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const plan_text = () => `/**
 * Billing amounts, dates and plan terms as text.
 *
 * @module components/billing/planText
 * @example
 * \`\`\`ts
 * priceOf(plan); // "$10.00 per member / month"
 * limitsOf(plan); // ["Up to 5 members"]
 * \`\`\`
 */
import type { Subscription, SubscriptionPlan } from "../../requests/Payments";

export const money = (amount: string | number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(amount));

export const day = (date: string | null) =>
  date ? new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" }) : "";

const period = ({ interval, interval_count: count }: SubscriptionPlan) =>
  count === 1 ? interval : \`\${count} \${interval}s\`;

export const priceOf = (plan: SubscriptionPlan) =>
  \`\${money(plan.price, plan.currency)}\${plan.pricing === "per_member" ? " per member" : ""} / \${period(plan)}\`;

export const limitsOf = ({ limits }: SubscriptionPlan) =>
  Object.entries(limits || {}).map(
    ([name, limit]) => \`Up to \${String(limit)} \${name.replace(/_/g, " ")}\`,
  );

export const nextDate = ({
  status,
  cancel_at_period_end,
  current_period_end,
  trial_end,
}: Subscription) => {
  switch (true) {
    case cancel_at_period_end:
      return \`Canceled. Yours until \${day(current_period_end)}.\`;
    case status === "trialing":
      return \`Free trial until \${day(trial_end)}.\`;
    default:
      return \`Renews on \${day(current_period_end)}.\`;
  }
};

const audiences = { solo: "For one person", group: "For groups", both: "" };

export const audienceOf = ({ audience }: SubscriptionPlan) => audiences[audience];
`;

const current_plan = () => `/**
 * The plan an account goes by: its price, when it renews or ends, the way to pay an overdue bill,
 * and canceling it or taking the cancel back. A plan held by an account above can only be changed there.
 *
 * @module components/billing/CurrentPlan
 * @example
 * \`\`\`tsx
 * import { CurrentPlan } from "@components/billing/CurrentPlan";
 * <CurrentPlan subscription={subscription} own onCancel={cancel} onResume={resume} />;
 * \`\`\`
 */
import React from "react";
import { Alert, Button, Tag } from "antd";
import type { Subscription } from "../../requests/Payments";
import { CancelPlan } from "./CancelPlan";
import { limitsOf, nextDate, priceOf } from "./planText";

interface CurrentPlanProps {
  subscription: Subscription | null;
  own: boolean;
  /** The provider's page for the overdue bill, where it has one */
  billUrl?: string | null;
  onCancel: () => void;
  onResume: () => void;
}

const overdue = ["past_due", "unpaid", "paused"];

/** PayPal has no page for one bill: it charges again once the buyer can pay */
const howToPay = ({ provider }: Subscription, own: boolean) =>
  own && provider === "paypal" ? "Update how you pay at PayPal, and it is charged again." : null;

export const CurrentPlan: React.FC<CurrentPlanProps> = ({
  subscription,
  own,
  billUrl,
  onCancel,
  onResume,
}) => {
  if (!subscription) return <p data-testid="current-plan">No plan yet. Pick one below.</p>;

  const { plan, quantity, status, cancel_at_period_end: canceling } = subscription,
    canResume = canceling && status !== "canceled";

  return (
    <div className="billing-current" data-testid="current-plan">
      <div className="row-between">
        <strong>{plan.name}</strong>
        <span>{priceOf(plan)}</span>
      </div>
      {plan.pricing === "per_member" && <div>Billed for {quantity} members.</div>}
      <div>{nextDate(subscription)}</div>
      <div>
        {limitsOf(plan).map((limit) => (
          <Tag key={limit}>{limit}</Tag>
        ))}
      </div>
      {overdue.includes(status) && (
        <Alert
          type="warning"
          showIcon
          message="The last bill is not paid yet."
          description={billUrl ? null : howToPay(subscription, own)}
          action={
            billUrl && (
              <Button size="small" href={billUrl} target="_blank" rel="noopener">
                Pay the bill
              </Button>
            )
          }
        />
      )}
      {!own && <div>Paid for by an account above this one.</div>}
      {own && (
        <div className="account-actions">
          {canResume && <Button onClick={onResume}>Keep my plan</Button>}
          {!canceling && <CancelPlan subscription={subscription} onCancel={onCancel} />}
        </div>
      )}
    </div>
  );
};
`;

const cancel_plan = () => `/**
 * The button that cancels a plan. It asks first, and tells how long the plan stays.
 *
 * @module components/billing/CancelPlan
 * @example
 * \`\`\`tsx
 * import { CancelPlan } from "./CancelPlan";
 * <CancelPlan subscription={subscription} onCancel={cancel} />;
 * \`\`\`
 */
import React from "react";
import { Button, Popconfirm } from "antd";
import type { Subscription } from "../../requests/Payments";
import { day } from "./planText";

interface CancelPlanProps {
  subscription: Subscription;
  onCancel: () => void;
}

export const CancelPlan: React.FC<CancelPlanProps> = ({ subscription, onCancel }) => (
  <Popconfirm
    title={\`Cancel \${subscription.plan.name}?\`}
    description={\`You keep it until \${day(subscription.current_period_end)}.\`}
    okText="Yes, cancel"
    cancelText="Keep it"
    onConfirm={onCancel}
  >
    <Button danger>Cancel plan</Button>
  </Popconfirm>
);
`;

const disabled_plans = () => `/**
 * The plans of accounts that were disabled. Such an account is in no list of accounts, while its
 * plan goes on being billed until it is canceled here.
 *
 * @module components/billing/DisabledPlans
 * @example
 * \`\`\`tsx
 * import { DisabledPlans } from "./DisabledPlans";
 * <DisabledPlans />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Alert, message } from "antd";
import {
  cancelSubscription,
  getDisabledAccounts,
  type DisabledAccount,
} from "../../requests/Payments";
import { attempt } from "../auth/account/panel";
import { CancelPlan } from "./CancelPlan";
import { nextDate, priceOf } from "./planText";

/** attempt has shown it already */
const ignoreShownError = () => null;

export const DisabledPlans: React.FC = () => {
  const [held, setHeld] = useState<DisabledAccount[]>([]),
    load = useCallback(
      () =>
        attempt(getDisabledAccounts())
          .then(({ data }) => setHeld(data))
          .catch(ignoreShownError),
      [],
    ),
    cancel = (id: string) =>
      attempt(cancelSubscription(id))
        .then(() => void message.success("The plan is canceled"))
        .then(load)
        .catch(ignoreShownError);

  useEffect(() => void load(), [load]);

  return held.map(({ account_name, subscription }) => (
    <Alert
      key={subscription.id}
      className="billing-open"
      type="warning"
      showIcon
      message={\`\${account_name} is disabled\`}
      description={\`\${subscription.plan.name}, \${priceOf(subscription.plan)}. \${nextDate(subscription)}\`}
      action={
        !subscription.cancel_at_period_end && (
          <CancelPlan
            subscription={subscription}
            onCancel={() => cancel(subscription.account_id)}
          />
        )
      }
    />
  ));
};
`;

const plan_picker = () => `/**
 * The subscription plans an account is offered, from the lowest tier up. The one it has is marked.
 *
 * @module components/billing/PlanPicker
 * @example
 * \`\`\`tsx
 * import { PlanPicker } from "@components/billing/PlanPicker";
 * <PlanPicker plans={plans} currentId={plan.id} action="Switch" onPick={pick} />;
 * \`\`\`
 */
import React from "react";
import { Button, List, Tag } from "antd";
import type { SubscriptionPlan } from "../../requests/Payments";
import { audienceOf, limitsOf, priceOf } from "./planText";

interface PlanPickerProps {
  plans: SubscriptionPlan[];
  currentId?: string;
  action: string;
  onPick: (plan: SubscriptionPlan) => void;
}

const details = (plan: SubscriptionPlan) =>
  [
    plan.description,
    ...limitsOf(plan),
    plan.trial_days > 0 && \`\${plan.trial_days} days free\`,
    audienceOf(plan),
  ]
    .filter(Boolean)
    .join(" · ");

export const PlanPicker: React.FC<PlanPickerProps> = ({ plans, currentId, action, onPick }) => (
  <List
    size="small"
    header="Plans"
    locale={{ emptyText: "No plans on offer" }}
    dataSource={[...plans].sort((a, b) => a.tier - b.tier || Number(a.price) - Number(b.price))}
    rowKey="id"
    renderItem={(plan) => (
      <List.Item
        actions={[
          plan.id === currentId ? (
            <Tag key="current">current</Tag>
          ) : (
            <Button
              key="pick"
              size="small"
              aria-label={\`\${action} to \${plan.name}\`}
              onClick={() => onPick(plan)}
            >
              {action}
            </Button>
          ),
        ]}
      >
        <List.Item.Meta title={\`\${plan.name}, \${priceOf(plan)}\`} description={details(plan)} />
      </List.Item>
    )}
  />
);
`;

const switch_plan_modal = () => `/**
 * Shows what switching to a plan costs before it happens: the credit for unused time, today's
 * charge and the next bill.
 *
 * @module components/billing/SwitchPlanModal
 * @example
 * \`\`\`tsx
 * import { SwitchPlanModal } from "@components/billing/SwitchPlanModal";
 * <SwitchPlanModal plan={plan} preview={preview} onConfirm={change} onCancel={close} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Descriptions, Modal } from "antd";
import type { SubscriptionPlan, SwitchPreview } from "../../requests/Payments";
import { day, money } from "./planText";

interface SwitchPlanModalProps {
  plan: SubscriptionPlan;
  preview: SwitchPreview;
  onConfirm: () => Promise<unknown>;
  onCancel: () => void;
}

const creditLabel = {
  first_bill: "Credit for unused time",
  refund: "Refunded after payment for unused time",
};

export const SwitchPlanModal: React.FC<SwitchPlanModalProps> = ({
  plan,
  preview,
  onConfirm,
  onCancel,
}) => {
  const [busy, setBusy] = useState(false),
    { currency, credit, credit_as, charge_today, next_bill, next_bill_at, quantity } = preview,
    confirm = () => {
      setBusy(true);
      return onConfirm().finally(() => setBusy(false));
    };

  return (
    <Modal
      open
      title={\`Switch to \${plan.name}?\`}
      okText="Switch plan"
      cancelText="Keep current plan"
      confirmLoading={busy}
      onOk={confirm}
      onCancel={onCancel}
    >
      <Descriptions
        column={1}
        size="small"
        items={[
          ...(plan.pricing === "per_member"
            ? [{ key: "members", label: "Members", children: quantity }]
            : []),
          { key: "credit", label: creditLabel[credit_as], children: money(credit, currency) },
          { key: "today", label: "Charged today", children: money(charge_today, currency) },
          {
            key: "next",
            label: \`Next bill, \${day(next_bill_at)}\`,
            children: money(next_bill, currency),
          },
        ]}
      />
    </Modal>
  );
};
`;

const payment_history = () => `/**
 * An account's bills and credits, newest first. One still pending can be read again from its
 * provider.
 *
 * @module components/billing/PaymentHistory
 * @example
 * \`\`\`tsx
 * import { PaymentHistory } from "@components/billing/PaymentHistory";
 * <PaymentHistory payments={payments} onCheck={check} />;
 * \`\`\`
 */
import React from "react";
import { Button, Table } from "antd";
import type { Payment } from "../../requests/Payments";
import { day, money } from "./planText";

interface PaymentHistoryProps {
  payments: Payment[];
  onCheck: (payment: Payment) => void;
}

const amountOf = ({ kind, amount, currency }: Payment) =>
  \`\${kind === "credit" ? "-" : ""}\${money(amount, currency)}\`;

const statusOf = ({ kind, status, refunded_amount, currency }: Payment) => {
  switch (true) {
    case kind === "credit":
      return "credit";
    case status === "partially_refunded":
      return \`\${money(refunded_amount, currency)} refunded\`;
    default:
      return status.replace(/_/g, " ");
  }
};

export const PaymentHistory: React.FC<PaymentHistoryProps> = ({ payments, onCheck }) => (
  <Table
    size="small"
    rowKey="id"
    title={() => "Payments"}
    locale={{ emptyText: "No payments yet" }}
    pagination={{ pageSize: 5, hideOnSinglePage: true }}
    dataSource={payments}
    columns={[
      {
        title: "Date",
        render: (_value, { paid_at, inserted_at }) => day(paid_at || inserted_at),
      },
      { title: "Amount", render: (_value, payment) => amountOf(payment) },
      {
        title: "Status",
        render: (_value, payment) => (
          <>
            {statusOf(payment)}{" "}
            {payment.status === "pending" && (
              <Button size="small" onClick={() => onCheck(payment)}>
                Check again
              </Button>
            )}
          </>
        ),
      },
    ]}
  />
);
`;

const billing_panel = () => `/**
 * Profile panel: the current account's plan, the plans it can have, and its payments. Picking a
 * plan opens the provider's page the first time; after that it shows what the switch costs. A page
 * left unpaid can be gone back to. For the account's admins only. The plans of the user's disabled
 * accounts can be canceled here too, whichever account they work in.
 *
 * @module components/billing/BillingPanel
 * @example
 * \`\`\`tsx
 * import { BillingPanel } from "@components/billing/BillingPanel";
 * <BillingPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Alert, Button, Segmented, Spin, message } from "antd";
import { useSelector } from "react-redux";
import {
  cancelSubscription,
  checkout,
  continuePayment,
  getPayment,
  getPlans,
  getProviders,
  getSubscription,
  listPayments,
  previewSwitch,
  resumeSubscription,
  switchPlan,
  type Payment,
  type Subscription,
  type SubscriptionPlan,
  type SwitchPreview,
} from "../../requests/Payments";
import { selectCurrentAccount } from "../../state/User";
import { PanelHeader, attempt, type PanelProps } from "../auth/account/panel";
import { CurrentPlan } from "./CurrentPlan";
import { DisabledPlans } from "./DisabledPlans";
import { OpenPayment } from "./OpenPayment";
import { PaymentHistory } from "./PaymentHistory";
import { PlanPicker } from "./PlanPicker";
import { SwitchPlanModal } from "./SwitchPlanModal";
import "./billing.css";

interface Billing {
  subscription: Subscription | null;
  plans: SubscriptionPlan[];
  payments: Payment[];
  providers: string[];
}

interface BillingDetailsProps {
  id: string;
  billing: Billing;
  load: () => Promise<unknown>;
}

interface Choice {
  plan: SubscriptionPlan;
  preview: SwitchPreview;
}

/** The profile opens on this section after the provider's page sends the buyer back */
const REOPEN = "immutable_profile_section";

/** The provider sends the buyer back to the page they left, wherever the UI is served */
const returnUrls = () => {
  const page = window.location.origin + window.location.pathname;
  return { success_url: \`\${page}?payment=success\`, cancel_url: \`\${page}?payment=cancel\` };
};

const providerNames: Record<string, string> = { stripe: "Card (Stripe)", paypal: "PayPal" };

const readBilling = (id: string): Promise<Billing> =>
  Promise.all([getSubscription(id), getPlans(id), listPayments(id), getProviders()]).then(
    ([subscription, plans, payments, providers]) => ({
      subscription: subscription.data,
      plans: plans.data.subscription_plans,
      payments: payments.data,
      providers: providers.data,
    }),
  );

/**
 * Back from the provider's page the payment may be ahead of its webhook, so it is read again. When
 * that fails, the billing read before stays
 */
const settleReturn = (id: string) => async (billing: Billing) => {
  const returned = new URLSearchParams(window.location.search).has("payment"),
    pending = billing.payments.find(
      ({ status, checkout_id }) => status === "pending" && checkout_id,
    );
  if (returned) window.history.replaceState({}, document.title, window.location.pathname);
  if (!returned || !pending) return billing;
  return attempt(getPayment(pending.id).then(() => readBilling(id))).catch(() => billing);
};

/** Opens the provider's page, or stays here when the request fails or needs no page */
const mayLeave = <T,>(request: () => Promise<T>, leaves: (answer: T) => boolean) => {
  sessionStorage.setItem(REOPEN, "billing");
  return attempt(request()).then(
    (answer) => {
      if (!leaves(answer)) sessionStorage.removeItem(REOPEN);
      return answer;
    },
    (error) => {
      sessionStorage.removeItem(REOPEN);
      throw error;
    },
  );
};

/** attempt has shown it already */
const ignoreShownError = () => null;

const BillingDetails: React.FC<BillingDetailsProps> = ({ id, billing, load }) => {
  const { subscription, plans, payments, providers } = billing,
    [provider, setProvider] = useState<string | null>(null),
    [choice, setChoice] = useState<Choice | null>(null),
    runThenLoad = (request: Promise<unknown>, done: string) =>
      attempt(request)
        .then(() => void message.success(done))
        .then(load)
        .catch(ignoreShownError),
    payable = payments.filter(
      ({ status, subscription_id, checkout_url }) =>
        status === "pending" && subscription_id && checkout_url,
    ),
    openPayment = payable.find(({ checkout_id }) => checkout_id),
    openBill = payable.find(({ checkout_id }) => !checkout_id),
    own = subscription?.account_id === id,
    /** Another plan would bill the same people twice */
    covered = !!subscription && !own && !subscription.cancel_at_period_end,
    payWith = provider || providers[0],
    buy = (plan: SubscriptionPlan) =>
      mayLeave(
        () =>
          checkout({
            account_id: id,
            plan_kind: "subscription",
            plan_id: plan.id,
            provider: payWith,
            ...returnUrls(),
          }),
        ({ data }) => !!data.checkout_url,
      )
        .then(load)
        .catch(ignoreShownError),
    goOn = ({ id: paymentId }: Payment) =>
      mayLeave(
        () => continuePayment(paymentId),
        ({ data }) => data.status === "pending",
      )
        .then(load)
        .catch(ignoreShownError),
    showCost = (plan: SubscriptionPlan) =>
      attempt(previewSwitch({ account_id: id, plan_id: plan.id }))
        .then(({ data }) => setChoice({ plan, preview: data }))
        .catch(ignoreShownError),
    change = ({ plan }: Choice) =>
      mayLeave(
        () => switchPlan({ account_id: id, plan_id: plan.id, ...returnUrls() }),
        ({ data }) => !!data.payment?.checkout_url,
      )
        .then(({ data }) => {
          if (!data.payment) message.success(\`You are on \${plan.name} now\`);
        })
        .then(() => setChoice(null))
        .then(load)
        .catch(ignoreShownError);

  return (
    <>
      <PanelHeader title="Billing">The plan and payments of the account you work in.</PanelHeader>
      <CurrentPlan
        subscription={subscription}
        own={own}
        billUrl={openBill?.checkout_url}
        onCancel={() => runThenLoad(cancelSubscription(id), "Your plan is canceled")}
        onResume={() => runThenLoad(resumeSubscription(id), "Your plan goes on")}
      />
      {openPayment && <OpenPayment payment={openPayment} onContinue={goOn} />}
      {!own && !covered && providers.length > 1 && (
        <Segmented
          aria-label="Pay with"
          value={payWith}
          onChange={setProvider}
          options={providers.map((value) => ({ value, label: providerNames[value] || value }))}
        />
      )}
      {providers.length === 0 && <p>Payments are not set up yet.</p>}
      {!covered && (
        <PlanPicker
          plans={providers.length ? plans : []}
          currentId={own && subscription.status !== "canceled" ? subscription.plan.id : undefined}
          action={own ? "Switch" : "Subscribe"}
          onPick={own ? showCost : buy}
        />
      )}
      <PaymentHistory
        payments={payments}
        onCheck={(payment) => attempt(getPayment(payment.id)).then(load).catch(ignoreShownError)}
      />
      {choice && (
        <SwitchPlanModal
          plan={choice.plan}
          preview={choice.preview}
          onConfirm={() => change(choice)}
          onCancel={() => setChoice(null)}
        />
      )}
    </>
  );
};

const AccountBilling: React.FC<{ id: string }> = ({ id }) => {
  const [billing, setBilling] = useState<Billing | null>(null),
    [failed, setFailed] = useState(false),
    load = useCallback(
      () => attempt(readBilling(id).then(settleReturn(id))).then(setBilling),
      [id],
    ),
    open = useCallback(() => {
      setFailed(false);
      load().catch(() => setFailed(true));
    }, [load]);

  useEffect(open, [open]);

  switch (true) {
    case billing !== null:
      return <BillingDetails id={id} billing={billing} load={load} />;
    case failed:
      return (
        <Alert
          type="error"
          showIcon
          message="Billing could not be loaded."
          action={
            <Button size="small" onClick={open}>
              Try again
            </Button>
          }
        />
      );
    default:
      return <Spin />;
  }
};

/** Another account starts anew, so nothing of the last one stays or arrives late */
export const BillingPanel: React.FC<PanelProps> = () => {
  const id = useSelector(selectCurrentAccount)?.id as string | undefined;
  return (
    <>
      <DisabledPlans />
      {id ? <AccountBilling key={id} id={id} /> : <p>You have no active account.</p>}
    </>
  );
};
`;

const billing_panel_test = () => `import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeAuthServer, renderWithStore, security, stubBrowser } from "@test/fakeAuthServer";
import { setUserdata } from "../../state/User";
import { AccountModal } from "../auth/account/AccountModal";

const plan = (id: string, price: string, overrides = {}) => ({
    id,
    name: id,
    description: null,
    price,
    currency: "USD",
    interval: "month",
    interval_count: 1,
    trial_days: 0,
    pricing: "flat",
    audience: "both",
    tier: Number(price),
    limits: {},
    ...overrides,
  }),
  basic = plan("Basic", "30.00"),
  pro = plan("Pro", "50.00", { limits: { members: 5 } }),
  held = (overrides = {}) => ({
    id: "s1",
    account_id: "Acme",
    status: "active",
    quantity: 1,
    current_period_end: "2030-01-31T12:00:00Z",
    cancel_at_period_end: false,
    plan: basic,
    ...overrides,
  }),
  payment = (overrides = {}) => ({
    id: "p1",
    kind: "charge",
    status: "paid",
    amount: "30.00",
    refunded_amount: "0",
    currency: "USD",
    checkout_id: "cs1",
    paid_at: "2030-01-01T12:00:00Z",
    ...overrides,
  }),
  billing = (subscription: object | null, overrides = {}) => ({
    "GET /users/security": () => security(),
    "GET /payments/providers": () => ({ data: ["stripe", "paypal"] }),
    "GET /payments/plans": () => ({
      data: { subscription_plans: [pro, basic], purchase_plans: [] },
    }),
    "GET /payments/subscription": () => ({ data: subscription }),
    "GET /payments/disabled_accounts": () => ({ data: [] }),
    "GET /payments": () => ({ data: [payment()] }),
    ...overrides,
  }),
  returnUrls = {
    success_url: "http://localhost:3000/?payment=success",
    cancel_url: "http://localhost:3000/?payment=cancel",
  },
  SignedIn = ({ admin, children }: React.PropsWithChildren<{ admin: boolean }>) => {
    const dispatch = useDispatch();
    useEffect(() => {
      dispatch(
        setUserdata({
          id: "u1",
          email: "me@example.com",
          accounts: [{ id: "Acme", name: "Acme", role: admin ? "owner" : "member", admin }],
          current_account_id: "Acme",
        } as any),
      );
    }, [dispatch, admin]);
    return children;
  },
  open = (admin = true) =>
    renderWithStore(
      <SignedIn admin={admin}>
        <AccountModal visible onCancel={() => null} />
      </SignedIn>,
    ),
  openBilling = async () => {
    open();
    await userEvent.click(await screen.findByRole("menuitem", { name: /Billing/ }));
    return screen.findByTestId("current-plan");
  },
  click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  stubBrowser();
});

test("a plain member has no billing panel", async () => {
  fakeAuthServer(billing(null));
  open(false);
  expect(await screen.findByRole("menuitem", { name: /Team/ })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: /Billing/ })).toBeNull();
});

test("an account without a plan subscribes with the provider it picks", async () => {
  const server = fakeAuthServer(
    billing(null, {
      "POST /payments/checkout": () => [201, { data: payment({ checkout_url: null }) }],
    }),
  );
  expect(await openBilling()).toHaveTextContent("No plan yet");
  await userEvent.click(screen.getByText("PayPal"));
  await click("Subscribe to Pro");
  await waitFor(() =>
    expect(server.called("POST /payments/checkout")[0]?.body).toEqual({
      account_id: "Acme",
      plan_kind: "subscription",
      plan_id: "Pro",
      provider: "paypal",
      ...returnUrls,
    }),
  );
});

test("switching shows the credit and today's charge first", async () => {
  const server = fakeAuthServer(
    billing(held(), {
      "POST /payments/subscription/preview": () => ({
        data: {
          credit: "10.00",
          credit_as: "first_bill",
          charge_today: "40.00",
          next_bill: "50.00",
          next_bill_at: "2030-02-28T12:00:00Z",
          currency: "USD",
          quantity: 1,
        },
      }),
      "PUT /payments/subscription": () => ({
        data: { subscription: held({ plan: pro }), payment: null },
      }),
    }),
  );
  await openBilling();
  await click("Switch to Pro");
  expect(await screen.findByText("$40.00")).toBeInTheDocument();
  expect(screen.getByText("$10.00")).toBeInTheDocument();
  expect(server.called("PUT /payments/subscription")).toHaveLength(0);

  await click("Switch plan");
  await waitFor(() =>
    expect(server.called("PUT /payments/subscription")[0]?.body).toEqual({
      account_id: "Acme",
      plan_id: "Pro",
      ...returnUrls,
    }),
  );
  await waitFor(() => expect(sessionStorage.getItem("immutable_profile_section")).toBeNull());
});

test("a plan is canceled, and the cancel taken back", async () => {
  const canceled = { current: false },
    server = fakeAuthServer(
      billing(null, {
        "GET /payments/subscription": () => ({
          data: held({ cancel_at_period_end: canceled.current }),
        }),
        "DELETE /payments/subscription": () => {
          canceled.current = true;
          return { data: held({ cancel_at_period_end: true }) };
        },
        "POST /payments/subscription/resume": () => {
          canceled.current = false;
          return { data: held() };
        },
      }),
    );
  expect(await openBilling()).toHaveTextContent("Renews on");
  await click("Cancel plan");
  await click("Yes, cancel");
  expect(await screen.findByText(/Yours until/)).toBeInTheDocument();

  await click("Keep my plan");
  expect(await screen.findByText(/Renews on/)).toBeInTheDocument();
  expect(server.called("POST /payments/subscription/resume")).toHaveLength(1);
});

test("a plan held above is shown and cannot be changed here", async () => {
  fakeAuthServer(billing(held({ account_id: "Parent" })));
  expect(await openBilling()).toHaveTextContent("Paid for by an account above this one");
  expect(screen.queryByRole("button", { name: "Cancel plan" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Subscribe to Pro" })).toBeNull();
});

test("a plan held above that ends leaves room for an own one", async () => {
  fakeAuthServer(billing(held({ account_id: "Parent", cancel_at_period_end: true })));
  await openBilling();
  expect(screen.getByRole("button", { name: "Subscribe to Pro" })).toBeInTheDocument();
});

test("a PayPal page left unpaid says how long it stays", async () => {
  fakeAuthServer(
    billing(null, {
      "GET /payments": () => ({
        data: [
          payment({
            status: "pending",
            provider: "paypal",
            subscription_id: "s1",
            checkout_url: "#pay",
          }),
        ],
      }),
    }),
  );
  await openBilling();
  expect(screen.getByText(/about 3 hours/)).toBeInTheDocument();
});

test("a payment page left unpaid can be gone back to", async () => {
  const server = fakeAuthServer(
    billing(null, {
      "GET /payments": () => ({
        data: [payment({ status: "pending", subscription_id: "s1", checkout_url: "#pay" })],
      }),
      "GET /payments/p1": () => ({ data: payment({ status: "canceled" }) }),
    }),
  );
  await openBilling();
  expect(screen.getByText("Your payment of $30.00 is not finished.")).toBeInTheDocument();
  await click("Continue your payment");
  await waitFor(() => expect(server.called("GET /payments/p1")).toHaveLength(1));
  await waitFor(() => expect(sessionStorage.getItem("immutable_profile_section")).toBeNull());
});

test("an overdue bill can be paid on the provider's page", async () => {
  const bill = payment({
    status: "pending",
    checkout_id: null,
    checkout_url: "https://pay.example/bill",
    subscription_id: "s1",
  });
  fakeAuthServer(
    billing(held({ status: "past_due" }), { "GET /payments": () => ({ data: [bill] }) }),
  );
  await openBilling();
  expect(await screen.findByRole("link", { name: "Pay the bill" })).toHaveAttribute(
    "href",
    "https://pay.example/bill",
  );
  expect(screen.queryByText(/is not finished/)).toBeNull();
});

test("the plan of a disabled account is canceled from another one, or from none", async () => {
  const off = held({ account_id: "Old" }),
    server = fakeAuthServer(
      billing(null, {
        "GET /payments/disabled_accounts": () => ({
          data: [
            {
              account_name: "Old team",
              subscription: {
                ...off,
                cancel_at_period_end: server.called("DELETE /payments/subscription").length > 0,
              },
            },
          ],
        }),
        "DELETE /payments/subscription": () => ({ data: off }),
      }),
    );
  await openBilling();
  expect(await screen.findByText("Old team is disabled")).toBeInTheDocument();
  await click("Cancel plan");
  await click("Yes, cancel");
  expect(await screen.findByText(/Canceled\\. Yours until/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Cancel plan" })).toBeNull();
});

test("billing that cannot be loaded says so, and can be tried again", async () => {
  const answers = { ready: false };
  fakeAuthServer(
    billing(held(), {
      "GET /payments/plans": () =>
        answers.ready
          ? { data: { subscription_plans: [basic], purchase_plans: [] } }
          : [502, { error: "down" }],
    }),
  );
  open();
  await userEvent.click(await screen.findByRole("menuitem", { name: /Billing/ }));
  expect(await screen.findByText("Billing could not be loaded.")).toBeInTheDocument();

  answers.ready = true;
  await click("Try again");
  expect(await screen.findByTestId("current-plan")).toHaveTextContent("Basic");
});

test("billing still shows when the payment cannot be read again", async () => {
  fakeAuthServer(
    billing(null, {
      "GET /payments": () => ({ data: [payment({ status: "pending" })] }),
      "GET /payments/p1": () => [502, { error: "the provider did not answer" }],
    }),
  );
  sessionStorage.setItem("immutable_profile_section", "billing");
  window.history.replaceState({}, "", "/?payment=success&checkout_id=cs1");
  open();
  expect(await screen.findByTestId("current-plan")).toHaveTextContent("No plan yet");
  expect(await screen.findByText("the provider did not answer")).toBeInTheDocument();
});

test("back from the provider's page, the pending payment is read again", async () => {
  const paid = { current: false },
    server = fakeAuthServer(
      billing(null, {
        "GET /payments/subscription": () => ({ data: paid.current ? held() : null }),
        "GET /payments": () => ({
          data: [payment({ status: paid.current ? "paid" : "pending" })],
        }),
        "GET /payments/p1": () => {
          paid.current = true;
          return { data: payment() };
        },
      }),
    );
  sessionStorage.setItem("immutable_profile_section", "billing");
  window.history.replaceState({}, "", "/?payment=success&checkout_id=cs1");
  open();
  expect(await screen.findByText(/Renews on/)).toBeInTheDocument();
  expect(server.called("GET /payments/p1")).toHaveLength(1);
  expect(window.location.search).toBe("");
});
`;

const open_payment = () => `/**
 * Says that a payment page was opened and not finished, with the way back to it. An account has
 * one such page at most. PayPal's cannot be ended, so the buyer is told how long it stays.
 *
 * @module components/billing/OpenPayment
 * @example
 * \`\`\`tsx
 * import { OpenPayment } from "./OpenPayment";
 * <OpenPayment payment={payment} onContinue={goOn} />;
 * \`\`\`
 */
import React from "react";
import { Alert, Button } from "antd";
import type { Payment } from "../../requests/Payments";
import { money } from "./planText";

interface OpenPaymentProps {
  payment: Payment;
  onContinue: (payment: Payment) => void;
}

export const OpenPayment: React.FC<OpenPaymentProps> = ({ payment, onContinue }) => (
  <Alert
    className="billing-open"
    type="info"
    showIcon
    message={\`Your payment of \${money(payment.amount, payment.currency)} is not finished.\`}
    description={
      payment.provider === "paypal" &&
      "PayPal keeps its page open for about 3 hours. Until then you can finish it, but not pick another plan or way to pay."
    }
    action={
      <Button size="small" onClick={() => onContinue(payment)}>
        Continue your payment
      </Button>
    }
  />
);
`;

const billing_styles = () => `.billing-current {
  display: grid;
  gap: 8px;
  margin-bottom: 16px;
  padding: 12px 16px;
  border: var(--imm-line-width) var(--imm-border-style) var(--imm-line);
  border-radius: var(--imm-radius);
  background: var(--imm-surface-sunken);
}

.billing-open {
  margin-bottom: 16px;
}

.billing-current .row-between,
.billing-current .account-actions {
  margin: 0;
}
`;

const gen_payments_billing_ui = async ({ TypescriptDir }: PaymentsAppData) => {
  const billingUiDir = join(TypescriptDir, "components/billing"),
    files: [string, string, string][] = [
      [billingUiDir, "planText.ts", plan_text()],
      [billingUiDir, "CurrentPlan.tsx", current_plan()],
      [billingUiDir, "CancelPlan.tsx", cancel_plan()],
      [billingUiDir, "DisabledPlans.tsx", disabled_plans()],
      [billingUiDir, "PlanPicker.tsx", plan_picker()],
      [billingUiDir, "SwitchPlanModal.tsx", switch_plan_modal()],
      [billingUiDir, "PaymentHistory.tsx", payment_history()],
      [billingUiDir, "OpenPayment.tsx", open_payment()],
      [billingUiDir, "BillingPanel.tsx", billing_panel()],
      [billingUiDir, "BillingPanel.test.tsx", billing_panel_test()],
      [billingUiDir, "billing.css", billing_styles()],
    ];
  return Promise.all(
    files.map(([dir, filename, content]) =>
      generateFile({ dir, filename, content }, "gen_payments_billing_ui"),
    ),
  ).then((all) => all.flat());
};

export { gen_payments_billing_ui };
