/**
 * Adds the Billing section to the account window that add_auth wrote. A window that was changed or
 * comes from an older version is left as it is, and the user is told.
 *
 * @module injectors/add_payments/billing_panel
 * @example
 * ```ts
 * import { add_payments_billing_panel } from "@/injectors/add_payments/billing_panel";
 * await add_payments_billing_panel(paymentsAppData(appData));
 * ```
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import type { PaymentsAppData } from "@/generators/add_payments";
import { format } from "@/utils/format";
import { log } from "@/utils/logger";
import { join } from "@/utils/path";

/** Each place the window names its sections, and what Billing adds after it */
const EDITS: [RegExp, string][] = [
  [/\n  ApartmentOutlined,\n/, "  CreditCardOutlined,\n"],
  [
    /\nimport \{ AccessPanel \} from "\.\/AccessPanel";\n/,
    'import { BillingPanel } from "../../billing/BillingPanel";\n',
  ],
  [/\n  \| "account-security"\n/, '  | "billing"\n'],
  [
    /\n *\{ key: "access", icon: <KeyOutlined \/>, label: "Access" \},\n/,
    '            { key: "billing", icon: <CreditCardOutlined />, label: "Billing" },\n',
  ],
  [/\nconst adminOnly: Section\[\] = \["access", /, '"billing", '],
  [/\n  access: AccessPanel,\n/, "  billing: BillingPanel,\n"],
];

const with_billing = (content: string) =>
  EDITS.reduce((text, [anchor, added]) => text.replace(anchor, (m) => `${m}${added}`), content);

const add_payments_billing_panel = async ({ AuthAccountUiDir }: PaymentsAppData) => {
  const file = join(AuthAccountUiDir, "AccountModal.tsx"),
    content = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (!content || content.includes("BillingPanel")) return [];
  if (!EDITS.every(([anchor]) => anchor.test(content))) {
    log(
      { level: 1, color: "YELLOW" },
      `\nThe account window has no Billing section yet: add BillingPanel to ${file}\n`,
    );
    return [];
  }
  writeFileSync(file, with_billing(content), "utf8");
  await format(file);
  return [file];
};

export { add_payments_billing_panel };
