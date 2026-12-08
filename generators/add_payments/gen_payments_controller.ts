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
  alias ${Web}.ApiSchemas

  @plan_fields ~w(id name description price currency coverage active billing_account_id metadata)a
  @subscription_plan_fields @plan_fields ++ ~w(interval interval_count trial_days)a
  @payment_fields ~w(id provider status amount currency checkout_id checkout_url subscription_id purchase_id billing_account_id user_id paid_at inserted_at)a
  @subscription_fields ~w(id status current_period_start current_period_end cancel_at_period_end trial_end billing_account_id user_id inserted_at)a
  @purchase_fields ~w(id status billing_account_id user_id inserted_at)a

  # The billing account a listing is for, sent as ?account_id=
  @account_param [
    %{name: "account_id", in: "query", required: true, schema: %{type: "string", format: "uuid"}}
  ]

  # Bodies built inline here, declared for mix swagger.update
  @doc false
  def __openapi__,
    do: %{
      providers: %{responses: %{200 => ApiSchemas.data(%{type: "array", items: %{type: "string"}})}},
      plans: %{
        parameters: @account_param,
        responses: %{
          200 =>
            ApiSchemas.data(%{
              type: "object",
              required: ["subscription_plans", "purchase_plans"],
              properties: %{
                subscription_plans: %{type: "array", items: ApiSchemas.subscription_plan()},
                purchase_plans: %{type: "array", items: ApiSchemas.plan()}
              }
            })
        }
      },
      create_plan: %{
        request: %{
          type: "object",
          required: ["kind", "account_id", "plan"],
          properties: %{
            kind: %{type: "string", enum: ["subscription", "purchase"]},
            account_id: %{type: "string", format: "uuid"},
            plan: ApiSchemas.plan_attrs()
          }
        },
        responses: %{
          201 =>
            ApiSchemas.data(
              Map.put(ApiSchemas.subscription_plan(), :required, ApiSchemas.plan().required),
              "A purchase plan has no interval, interval_count or trial_days"
            )
        }
      },
      entitlements: %{
        parameters: @account_param,
        responses: %{
          200 =>
            ApiSchemas.data(%{
              type: "object",
              required: ["subscriptions", "purchases"],
              properties: %{
                subscriptions: %{type: "array", items: ApiSchemas.subscription()},
                purchases: %{type: "array", items: ApiSchemas.purchase()}
              }
            })
        }
      },
      index: %{parameters: @account_param, responses: %{200 => ApiSchemas.data(%{type: "array", items: ApiSchemas.payment()})}},
      checkout: %{
        request: %{
          type: "object",
          required: ["account_id", "plan_kind", "plan_id"],
          properties: %{
            account_id: %{type: "string", format: "uuid"},
            plan_kind: %{type: "string", enum: ["subscription", "purchase"]},
            plan_id: %{type: "string", format: "uuid"},
            provider: %{type: "string", default: "stripe", description: "One of GET /api/payments/providers"},
            success_url: %{type: "string", format: "uri"},
            cancel_url: %{type: "string", format: "uri"}
          }
        },
        responses: %{201 => ApiSchemas.data(ApiSchemas.payment())}
      },
      show: %{responses: %{200 => ApiSchemas.data(ApiSchemas.payment())}}
    }

  @doc "GET /api/payments/providers: the payment provider ids checkout accepts."
  def providers(conn, _params), do: json(conn, %{data: Payments.Gateway.providers()})

  @doc "GET /api/payments/plans?account_id=: the account's subscription and purchase plans."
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

  @doc "POST /api/payments/plans: adds a subscription or purchase plan to an account the user manages."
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

  @doc "GET /api/payments/entitlements?account_id=: the active subscriptions and paid purchases covering the account."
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

  @doc "GET /api/payments?account_id=: the account's payments, newest first."
  def index(conn, %{"account_id" => account_id}) do
    with :ok <- authorize(conn, account_id) do
      json(conn, %{data: Enum.map(Payments.list_payments(account_id), &Map.take(&1, @payment_fields))})
    end
  end

  @doc "POST /api/payments/checkout: starts a checkout for a plan and answers the pending payment with its checkout url."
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

  @doc "GET /api/payments/:id: the payment, synced again from its provider."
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

  @doc "The user for an API access token or a session token, or nil"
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

// The OpenAPI schemas PaymentsJSONController declares in __openapi__/0
const api_schemas = ({ Web }: PaymentsAppData) => `defmodule ${Web}.ApiSchemas do
  @moduledoc """
  OpenAPI schemas for PaymentsJSONController's \`__openapi__/0\`: plans, payments, subscriptions and
  purchases as the controller renders them (Map.take of the schema fields).

  ## Examples

      ${Web}.ApiSchemas.data(${Web}.ApiSchemas.payment())
  """

  @uuid %{type: "string", format: "uuid"}
  @nullable_uuid %{type: ["string", "null"], format: "uuid"}
  @timestamp %{type: "string", format: "date-time"}
  @nullable_timestamp %{type: ["string", "null"], format: "date-time"}
  @money %{type: "string", format: "decimal"}
  # metadata is free-form JSON the plan's owner chose
  @json_object %{
    type: "object",
    additionalProperties: %{type: ["string", "number", "boolean", "object", "array", "null"]}
  }

  @doc false
  def data(schema, description \\\\ nil),
    do: %{
      type: "object",
      required: ["data"],
      properties: %{data: if(description, do: Map.put(schema, :description, description), else: schema)}
    }

  defp object(properties),
    do: %{type: "object", required: properties |> Map.keys() |> Enum.map(&to_string/1), properties: properties}

  @doc false
  def plan,
    do:
      object(%{
        id: @uuid,
        name: %{type: "string"},
        description: %{type: ["string", "null"]},
        price: @money,
        currency: %{type: "string"},
        coverage: %{type: "string", enum: ["self", "subtree"]},
        active: %{type: "boolean"},
        billing_account_id: @nullable_uuid,
        metadata: @json_object
      })

  @doc false
  def subscription_plan,
    do:
      plan()
      |> Map.update!(:required, &(&1 ++ ~w(interval interval_count trial_days)))
      |> Map.update!(
        :properties,
        &Map.merge(&1, %{
          interval: %{type: "string", enum: ["day", "week", "month", "year"]},
          interval_count: %{type: "integer", minimum: 1},
          trial_days: %{type: "integer", minimum: 0}
        })
      )

  @doc false
  def plan_attrs,
    do: %{
      type: "object",
      required: ["name", "price"],
      properties: %{
        name: %{type: "string"},
        description: %{type: "string"},
        price: %{type: ["string", "number"], description: "Greater than 0"},
        currency: %{type: "string", default: "USD"},
        coverage: %{type: "string", enum: ["self", "subtree"], default: "self"},
        active: %{type: "boolean", default: true},
        provider_price_ids: %{type: "object", additionalProperties: %{type: "string"}},
        metadata: @json_object,
        interval: %{type: "string", enum: ["day", "week", "month", "year"], description: "subscription only"},
        interval_count: %{type: "integer", minimum: 1, description: "subscription only"},
        trial_days: %{type: "integer", minimum: 0, description: "subscription only"}
      }
    }

  @doc false
  def payment,
    do:
      object(%{
        id: @uuid,
        provider: %{type: "string"},
        status: %{type: "string"},
        amount: @money,
        currency: %{type: "string"},
        checkout_id: %{type: ["string", "null"]},
        checkout_url: %{type: ["string", "null"], format: "uri"},
        subscription_id: @nullable_uuid,
        purchase_id: @nullable_uuid,
        billing_account_id: @uuid,
        user_id: @nullable_uuid,
        paid_at: @nullable_timestamp,
        inserted_at: @timestamp
      })

  @doc false
  def subscription,
    do:
      object(%{
        id: @uuid,
        status: %{type: "string"},
        current_period_start: @nullable_timestamp,
        current_period_end: @nullable_timestamp,
        cancel_at_period_end: %{type: "boolean"},
        trial_end: @nullable_timestamp,
        billing_account_id: @uuid,
        user_id: @nullable_uuid,
        inserted_at: @timestamp,
        plan: subscription_plan()
      })

  @doc false
  def purchase,
    do:
      object(%{
        id: @uuid,
        status: %{type: "string"},
        billing_account_id: @uuid,
        user_id: @nullable_uuid,
        inserted_at: @timestamp,
        plan: plan()
      })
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
        dir: data.ControllersDir,
        filename: "api_schemas.ex",
        content: api_schemas(data),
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

export { api_auth, api_schemas, gen_payments_controller };
