/**
 * Writes the module that logs a plan change someone made and has the account's people told, through the auth app's admin log.
 *
 * @module generators/add_payments/gen_payments_plan_notices
 * @example
 * ```ts
 * import { gen_payments_plan_notices } from "@/generators/add_payments/gen_payments_plan_notices";
 * await gen_payments_plan_notices(paymentsAppData(appData));
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { log } from "@/utils/logger";
import { generateFile } from "..";
import { PaymentsAppData } from "./payments_app_data";

const plan_notices = ({
  Web,
  AuthWeb,
}: PaymentsAppData) => `defmodule ${Web}.Payments.PlanNotices do
  @moduledoc """
  Logs what someone changed about an account's plan, and has everyone in the account told, next to
  the other changes admins make (\`${AuthWeb}.Accounts.AdminLog\`). It names the plan and nothing about
  its price.

  The plan changed at the provider already, so a log that fails is only reported.

  ## Examples

      ${Web}.Payments.PlanNotices.tell(:plan_switched, user, account_id, "Pro")
  """
  require Logger

  alias ${AuthWeb}.Accounts
  alias ${AuthWeb}.Accounts.{Account, AdminLog, User}

  @doc "Logs the change by the user, or by the user with this id, to the plan of this name."
  def tell(action, %User{} = user, account_id, plan) do
    opts = [
      by: user,
      account: %Account{id: account_id},
      affected: fn _rows ->
        Accounts.people([account_id | Accounts.descendant_ids(account_id)])
      end,
      reason_needed: :never
    ]

    AdminLog.record(action, opts, fn _rows -> {:ok, account_id, %{plan: plan}} end)
  rescue
    error -> Logger.error("A plan change was not logged: #{Exception.message(error)}")
  end

  def tell(action, user_id, account_id, plan) do
    with %User{} = user <- Accounts.find_user(user_id), do: tell(action, user, account_id, plan)
  end
end
`;

const plan_notices_without_a_log = ({
  Web,
}: PaymentsAppData) => `defmodule ${Web}.Payments.PlanNotices do
  @moduledoc """
  Reports what someone changed about an account's plan. This auth app was made before the admin
  log, so nobody is emailed and the change is only in the server's output.

  ## Examples

      ${Web}.Payments.PlanNotices.tell(:plan_switched, user, account_id, "Pro")
  """
  require Logger

  @doc "Reports the change to the plan of this name."
  def tell(action, _user, account_id, plan),
    do: Logger.info("#{action}: #{plan} for account #{account_id}")
end
`;

/** Whether the auth app has the admin log; one made before it does not */
const auth_logs_changes = ({ AuthLibDir }: PaymentsAppData) =>
  existsSync(join(AuthLibDir, "accounts/admin_log.ex"));

const gen_payments_plan_notices = (data: PaymentsAppData) => {
  const { PaymentsDir: dir } = data,
    logged = auth_logs_changes(data),
    content = logged ? plan_notices(data) : plan_notices_without_a_log(data);
  if (!logged)
    log(
      { level: 1, color: "YELLOW" },
      "\nThis auth app has no admin log: plan changes are not logged or emailed, and the payments tests that need it are left out.\n",
    );
  return generateFile({ dir, filename: "plan_notices.ex", content }, "gen_payments_plan_notices");
};

export { auth_logs_changes, gen_payments_plan_notices };
