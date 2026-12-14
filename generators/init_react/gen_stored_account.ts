/**
 * Writes utils/storedAccount.ts: the current account, which the request library and the socket context
 * send with each request. Kept when it is already there.
 *
 * @module generators/init_react/gen_stored_account
 * @example
 * ```ts
 * import { gen_stored_account } from "@/generators/init_react/gen_stored_account";
 * await gen_stored_account(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFileOnce } from "..";
import { AppData } from "@/readers/get_app_data";

const gen_stored_account = async ({ LibDir }: AppData) => {
  const dir = join(LibDir, "lib/typescript/utils"),
    content = `/**
 * The current account, kept in the browser so requests and sockets can name it without the store.
 * Only ids are stored, never a token. React Native has no localStorage, so there it lasts until
 * the app closes; a server render stores nothing.
 *
 * @module utils/storedAccount
 * @example
 * \`\`\`ts
 * import { accountHeaders, storeAccountId } from "@utils/storedAccount";
 * storeAccountId(account.id);
 * fetch(url, { headers: accountHeaders("GET") });
 * \`\`\`
 */
const ACCOUNT_KEY = "immutable_account_id";
const SUB_ACCOUNTS_KEY = "immutable_account_subtree";

const native = new Map<string, string>();
const isNative = () => typeof navigator !== "undefined" && navigator.product === "ReactNative";

const read = (key: string) => {
  try {
    return isNative() ? native.get(key) || null : localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeNative = (key: string, value: string | null) =>
  value ? native.set(key, value) : native.delete(key);

const writeBrowser = (key: string, value: string | null) =>
  value ? localStorage.setItem(key, value) : localStorage.removeItem(key);

const write = (key: string, value: string | null) => {
  try {
    if (isNative()) writeNative(key, value);
    else writeBrowser(key, value);
  } catch {
    return;
  }
};

const readAccountId = () => read(ACCOUNT_KEY);
const storeAccountId = (id: string | null) => write(ACCOUNT_KEY, id);
const readIncludeSubAccounts = () => read(SUB_ACCOUNTS_KEY) === "true";
const storeIncludeSubAccounts = (include: boolean) =>
  write(SUB_ACCOUNTS_KEY, include ? "true" : null);

/** The account a request acts in; only reads may span its sub-accounts */
const accountHeaders = (method = "GET"): Record<string, string> => {
  const id = readAccountId(),
    spans = method.toUpperCase() === "GET" && readIncludeSubAccounts();
  return id ? { "X-Account-Id": id, ...(spans ? { "X-Account-Scope": "subtree" } : {}) } : {};
};

export {
  accountHeaders,
  readAccountId,
  readIncludeSubAccounts,
  storeAccountId,
  storeIncludeSubAccounts,
};
`;

  return generateFileOnce({ dir, filename: "storedAccount.ts", content }, "gen_stored_account");
};

export { gen_stored_account };
