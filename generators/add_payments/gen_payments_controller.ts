/**
 * Writes the payments JSON controller and the ApiAuth plug.
 *
 * @module generators/add_payments/gen_payments_controller
 * @example
 * ```ts
 * import { gen_payments_controller } from "@/generators/add_payments/gen_payments_controller";
 * gen_payments_controller(paymentsAppData(appData));
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const controller = ({ Web }: PaymentsAppData) => `defmodule ${Web}.PaymentsJSONController do
  @moduledoc """
  Plans, checkout, payments and entitlements for the signed-in user's accounts.

  ## Examples

      GET /api/payments/plans?account_id=...
      POST /api/payments/checkout
  """
  use ${Web}, :controller

  alias ${Web}.Payments

  @plan_fields ~w(id name description price currency coverage active billing_account_id metadata)a
  @subscription_plan_fields @plan_fields ++ ~w(interval interval_count trial_days)a
  @payment_fields ~w(id provider status amount currency checkout_id checkout_url subscription_id purchase_id billing_account_id user_id paid_at inserted_at)a
  @subscription_fields ~w(id status current_period_start current_period_end cancel_at_period_end trial_end billing_account_id user_id inserted_at)a
  @purchase_fields ~w(id status billing_account_id user_id inserted_at)a

  def providers(conn, _params), do: json(conn, %{data: Payments.Gateway.providers()})

  def plans(conn, %{"account_id" => account_id}) do
    with :ok <- authorize(conn, account_id) do
      json(conn, %{
        data: %{
          subscription_plans: Enum.map(Payments.list_subscription_plans(account_id), &Map.take(&1, @subscription_plan_fields)),
          purchase_plans: Enum.map(Payments.list_purchase_plans(account_id), &Map.take(&1, @plan_fields))
        }
      })
    end
  end

  def create_plan(conn, %{"kind" => kind, "account_id" => account_id, "plan" => attrs}) do
    with :ok <- authorize(conn, account_id),
         {:ok, plan} <- Payments.create_plan(kind, account_id, attrs) do
      conn |> put_status(:created) |> json(%{data: Map.take(plan, @subscription_plan_fields)})
    else
      {:error, %Ecto.Changeset{} = changeset} -> error(conn, :unprocessable_entity, errors(changeset))
      {:error, :unknown_plan_kind} -> error(conn, :unprocessable_entity, "kind must be subscription or purchase")
      halted -> halted
    end
  end

  def entitlements(conn, %{"account_id" => account_id}) do
    with :ok <- authorize(conn, account_id) do
      %{subscriptions: subscriptions, purchases: purchases} = Payments.entitlements(account_id)

      json(conn, %{
        data: %{
          subscriptions: Enum.map(subscriptions, &with_plan(&1, @subscription_fields, @subscription_plan_fields)),
          purchases: Enum.map(purchases, &with_plan(&1, @purchase_fields, @plan_fields))
        }
      })
    end
  end

  defp with_plan(record, fields, plan_fields), do: record |> Map.take(fields) |> Map.put(:plan, Map.take(record.plan, plan_fields))

  def index(conn, %{"account_id" => account_id}) do
    with :ok <- authorize(conn, account_id) do
      json(conn, %{data: Enum.map(Payments.list_payments(account_id), &Map.take(&1, @payment_fields))})
    end
  end

  def checkout(conn, params) do
    params = Map.put(params, "origin", origin(conn))

    case Payments.checkout(conn.assigns.current_user, params) do
      {:ok, payment} -> conn |> put_status(:created) |> json(%{data: Map.take(payment, @payment_fields)})
      {:error, :forbidden} -> error(conn, :forbidden, "not your account")
      {:error, :plan_not_found} -> error(conn, :not_found, "plan not offered to this account")
      {:error, :unknown_provider} -> error(conn, :unprocessable_entity, "unknown provider")
      {:error, :bad_request} -> error(conn, :bad_request, "account_id, plan_kind and plan_id are required")
      {:error, %Ecto.Changeset{} = changeset} -> error(conn, :unprocessable_entity, errors(changeset))
      {:error, reason} -> error(conn, :bad_gateway, inspect(reason))
    end
  end

  def show(conn, %{"id" => id}) do
    with %{} = payment <- Payments.get_payment(id),
         :ok <- authorize(conn, Payments.account_id(payment.billing_account_id)),
         {:ok, payment} <- Payments.sync_payment(payment) do
      json(conn, %{data: Map.take(payment, @payment_fields)})
    else
      nil -> error(conn, :not_found, "not found")
      {:error, reason} -> error(conn, :bad_gateway, inspect(reason))
      halted -> halted
    end
  end

  # The UI that asked, when it is one CORS allows; checkout returns there
  defp origin(conn) do
    origin = conn |> get_req_header("origin") |> List.first()
    if origin, do: origin, else: ${Web}.Endpoint.url()
  end

  defp authorize(conn, account_id) do
    case Payments.can_manage?(conn.assigns.current_user, account_id) do
      true -> :ok
      false -> error(conn, :forbidden, "not your account")
    end
  end

  defp error(conn, status, message), do: conn |> put_status(status) |> json(%{error: message}) |> halt()

  defp errors(changeset),
    do: Ecto.Changeset.traverse_errors(changeset, fn {message, opts} -> Enum.reduce(opts, message, fn {key, value}, acc -> String.replace(acc, "%{#{key}}", to_string(value)) end) end)
end
`;

// Bearer tokens issued by the auth app, as the web app's ApiAuth plug checks them; also used by
// gen for add_api apps whose routes require access tags
const api_auth = ({ Web, AuthWeb }: Pick<PaymentsAppData, "Web" | "AuthWeb">) => `defmodule ${Web}.Plugs.ApiAuth do
  @moduledoc """
  Requires a bearer token issued by the auth app: a PASETO access token, checked by its
  signature, or a session token, checked in the auth database.

  ## Examples

      plug ${Web}.Plugs.ApiAuth
      ${Web}.Plugs.ApiAuth.user_from_token(token)
  """
  @behaviour Plug

  import Plug.Conn
  import Phoenix.Controller, only: [json: 2]

  alias ${AuthWeb}.Accounts
  alias ${AuthWeb}.Accounts.ApiToken

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(conn, _opts) do
    case conn |> get_req_header("authorization") |> bearer() |> user_from_token() do
      nil -> conn |> put_status(:unauthorized) |> json(%{error: "Not authenticated"}) |> halt()
      user -> assign(conn, :current_user, user)
    end
  end

  def user_from_token(encoded) when is_binary(encoded) do
    if ApiToken.access_token?(encoded), do: ApiToken.user_from_token(encoded), else: session_user(encoded)
  end

  def user_from_token(_encoded), do: nil

  defp session_user(encoded) do
    case Base.url_decode64(encoded) do
      {:ok, token} -> Accounts.get_user_by_session_token(token)
      :error -> nil
    end
  end

  defp bearer(["Bearer " <> encoded]), do: encoded
  defp bearer(_headers), do: nil
end
`;

const gen_payments_controller = async (data: PaymentsAppData) =>
  Promise.all([
    generateFile(
      {
        dir: data.ControllersDir,
        filename: "payments_json_controller.ex",
        content: controller(data),
      },
      "gen_payments_controller",
    ),
    generateFile(
      {
        dir: join(data.ControllersDir, "../plugs"),
        filename: "api_auth.ex",
        content: api_auth(data),
      },
      "gen_payments_controller",
    ),
  ]).then((files) => files.flat());

export { api_auth, gen_payments_controller };
