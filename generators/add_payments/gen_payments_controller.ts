import { generateFile } from "..";
import type { PaymentsAppData } from "./payments_app_data";

const controller = ({ Web }: PaymentsAppData) => `defmodule ${Web}.PaymentsJSONController do
  @moduledoc "Plans and payments for the signed-in user's accounts"
  use ${Web}, :controller

  alias ${Web}.Payments

  @plan_fields ~w(id name description price currency active account_id metadata)a
  @subscription_fields @plan_fields ++ ~w(interval interval_count trial_days)a
  @payment_fields ~w(id plan_kind plan_id provider status amount currency checkout_id checkout_url account_id user_id inserted_at)a

  def providers(conn, _params), do: json(conn, %{data: Payments.Gateway.providers()})

  def plans(conn, %{"account_id" => account_id}) do
    with :ok <- authorize(conn, account_id) do
      json(conn, %{
        data: %{
          subscription_plans: Enum.map(Payments.list_subscription_plans(account_id), &Map.take(&1, @subscription_fields)),
          purchase_plans: Enum.map(Payments.list_purchase_plans(account_id), &Map.take(&1, @plan_fields))
        }
      })
    end
  end

  def create_plan(conn, %{"kind" => kind, "plan" => %{"account_id" => account_id} = attrs}) do
    with :ok <- authorize(conn, account_id),
         {:ok, plan} <- Payments.create_plan(kind, attrs) do
      conn |> put_status(:created) |> json(%{data: Map.take(plan, @subscription_fields)})
    else
      {:error, %Ecto.Changeset{} = changeset} -> error(conn, :unprocessable_entity, errors(changeset))
      {:error, :unknown_plan_kind} -> error(conn, :unprocessable_entity, "kind must be subscription or purchase")
      halted -> halted
    end
  end

  def index(conn, %{"account_id" => account_id}) do
    with :ok <- authorize(conn, account_id) do
      json(conn, %{data: Enum.map(Payments.list_payments(account_id), &Map.take(&1, @payment_fields))})
    end
  end

  def checkout(conn, params) do
    params = Map.put(params, "origin", ${Web}.UIUrl.origin(conn))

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
         :ok <- authorize(conn, payment.account_id),
         {:ok, payment} <- Payments.sync_payment(payment) do
      json(conn, %{data: Map.take(payment, @payment_fields)})
    else
      nil -> error(conn, :not_found, "not found")
      {:error, reason} -> error(conn, :bad_gateway, inspect(reason))
      halted -> halted
    end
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

const gen_payments_controller = async (data: PaymentsAppData) =>
  generateFile({ dir: data.ControllersDir, filename: "payments_json_controller.ex", content: controller(data) }, "gen_payments_controller");

export { gen_payments_controller };
