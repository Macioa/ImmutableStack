/**
 * Starts the auth app's NoticeMailer after its endpoint, which emails people what an admin changed for them.
 *
 * @module injectors/add_auth/add_auth_notice_mailer
 * @example
 * ```ts
 * import { add_auth_notice_mailer } from "@/injectors/add_auth/add_auth_notice_mailer";
 * await add_auth_notice_mailer(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { edit_once } from "@/utils/edit_once";
import { ApiAppData } from "@/generators/add_api";

const CALLER = "add_auth_notice_mailer";

const add_auth_notice_mailer = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const application = join(AuthLibDir, "application.ex"),
    child = `${ApiNameCamel}.Accounts.NoticeMailer`;

  return [
    ...edit_once(
      application,
      child,
      new RegExp(`^( *)${ApiNameCamel}\\.Endpoint\\s*$`, "m"),
      (endpoint) => `${endpoint.trimEnd()},\n        ${child}`,
      CALLER,
    ),
    ...edit_once(
      application,
      "mailer of admin notices",
      /its telemetry and endpoint\./,
      () => "its telemetry, endpoint and the mailer of admin notices.",
      CALLER,
    ),
  ];
};

export { add_auth_notice_mailer };
