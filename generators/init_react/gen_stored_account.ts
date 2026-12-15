/**
 * Writes utils/storedAccount.ts: the current account, which a token refresh switches the session to
 * and the socket context joins with. Kept when it is already there.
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
 * The current account, kept in the browser so token refreshes and sockets can name it without the store.
 * Requests never send it as a header: the session keeps it on the server and signs it into the access
 * token, so switching account marks the token stale and the next request switches the session first. Only ids are stored, never a token. React Native has no localStorage, so there it lasts until
 * the app closes; a server render stores nothing.
 *
 * @module utils/storedAccount
 * @example
 * \`\`\`ts
 * import { accountClaims, storeAccountId } from "@utils/storedAccount";
 * storeAccountId(account.id);
 * fetch(tokenUrl, { method: "POST", body: JSON.stringify(accountClaims()) });
 * \`\`\`
 */
const ACCOUNT_KEY = "immutable_account_id";
const SUB_ACCOUNTS_KEY = "immutable_account_subtree";
const STALE_KEY = "immutable_account_token_stale";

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

const markAccountTokenStale = (stale: boolean) => write(STALE_KEY, stale ? "true" : null);
const accountTokenStale = () => read(STALE_KEY) === "true";

const readAccountId = () => read(ACCOUNT_KEY);
const storeAccountId = (id: string | null) => {
  if (id !== readAccountId()) markAccountTokenStale(Boolean(id));
  write(ACCOUNT_KEY, id);
};
const readIncludeSubAccounts = () => read(SUB_ACCOUNTS_KEY) === "true";
const storeIncludeSubAccounts = (include: boolean) => {
  if (include !== readIncludeSubAccounts()) markAccountTokenStale(true);
  write(SUB_ACCOUNTS_KEY, include ? "true" : null);
};

/** The account switch a token refresh sends; null clears it. The server widens only reads to sub-accounts */
const accountClaims = (): { account_id: string | null; scope: "self" | "subtree" } => ({
  account_id: readAccountId(),
  scope: readIncludeSubAccounts() ? "subtree" : "self",
});

export {
  accountClaims,
  accountTokenStale,
  markAccountTokenStale,
  readAccountId,
  readIncludeSubAccounts,
  storeAccountId,
  storeIncludeSubAccounts,
};
`;

  return generateFileOnce({ dir, filename: "storedAccount.ts", content }, "gen_stored_account");
};

export { gen_stored_account };
