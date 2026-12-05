import { join } from "@/utils/path";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

// Requests for every UI: plans offered to an account, checkout, and payment status
const requests = ({ ApiPort }: PaymentsAppData) => `import type { Dispatch } from "redux";
import { withSlash, Request } from "./index";
import type { requestAPIinterface } from "./index";

const AUTH_URL = withSlash(
  (import.meta as any).env["VITE_UI_AUTH_URL"] || "http://localhost:${ApiPort || 4001}",
);

type PlanKind = "subscription" | "purchase";

interface Plan {
  id: string;
  name: string;
  description: string | null;
  price: string;
  currency: string;
  active: boolean;
  account_id: string | null;
  metadata: Record<string, unknown>;
}

interface SubscriptionPlan extends Plan {
  interval: "day" | "week" | "month" | "year";
  interval_count: number;
  trial_days: number;
}

interface Plans {
  subscription_plans: SubscriptionPlan[];
  purchase_plans: Plan[];
}

interface Payment {
  id: string;
  plan_kind: PlanKind;
  plan_id: string;
  provider: string;
  status: "pending" | "paid" | "failed" | "refunded" | "canceled";
  amount: string;
  currency: string;
  checkout_id: string | null;
  checkout_url: string | null;
  account_id: string;
  user_id: string;
  inserted_at: string;
}

interface CheckoutParams {
  account_id: string;
  plan_kind: PlanKind;
  plan_id: string;
  provider?: string;
  success_url?: string;
  cancel_url?: string;
}

// Same request core and session cookie as the auth requests
const paymentsAPI = <T = any,>(details: requestAPIinterface, dispatch?: Dispatch) =>
  Request.API<T>(
    { baseUrl: AUTH_URL, ...details, options: { credentials: "include", ...details.options } },
    dispatch,
  );

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

const query = (params: Record<string, string>) => new URLSearchParams(params).toString();

const getProviders = (dispatch?: Dispatch) =>
  paymentsAPI<{ data: string[] }>({ name: "getPaymentProviders", route: "api/payments/providers", options: json("GET") }, dispatch);

const getPlans = (account_id: string, dispatch?: Dispatch) =>
  paymentsAPI<{ data: Plans }>(
    { name: "getPlans", route: \`api/payments/plans?\${query({ account_id })}\`, options: json("GET") },
    dispatch,
  );

const createPlan = (kind: PlanKind, plan: Partial<SubscriptionPlan> & { account_id: string }, dispatch?: Dispatch) =>
  paymentsAPI<{ data: Plan }>({ name: "createPlan", route: "api/payments/plans", options: json("POST", { kind, plan }) }, dispatch);

const listPayments = (account_id: string, dispatch?: Dispatch) =>
  paymentsAPI<{ data: Payment[] }>(
    { name: "listPayments", route: \`api/payments?\${query({ account_id })}\`, options: json("GET") },
    dispatch,
  );

const getPayment = (id: string, dispatch?: Dispatch) =>
  paymentsAPI<{ data: Payment }>({ name: "getPayment", route: \`api/payments/\${id}\`, options: json("GET") }, dispatch);

// Opens the provider's checkout page once the payment is recorded
const checkout = (params: CheckoutParams, dispatch?: Dispatch) =>
  paymentsAPI<{ data: Payment }>(
    {
      name: "checkout",
      route: "api/payments/checkout",
      options: json("POST", params),
      callback: ({ data }: { data: Payment }) => data?.checkout_url && window.location.assign(data.checkout_url),
    },
    dispatch,
  );

export { getProviders, getPlans, createPlan, listPayments, getPayment, checkout };
export type { Plan, SubscriptionPlan, Plans, Payment, PlanKind, CheckoutParams };
`;

const gen_payments_typescript = async (data: PaymentsAppData) =>
  generateFile(
    { dir: join(data.LibDir || "", "lib/typescript/requests"), filename: "Payments.tsx", content: requests(data) },
    "gen_payments_typescript"
  );

export { gen_payments_typescript };
