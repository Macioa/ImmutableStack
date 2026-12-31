/**
 * Writes the auth TypeScript requests and Redux user state.
 *
 * @module generators/add_auth/add_auth_typescript
 * @example
 * ```ts
 * import { add_auth_user_requests } from "@/generators/add_auth/add_auth_typescript";
 * add_auth_user_requests(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_user_requests = async ({
  LibDir,
  ApiNameSnake: _ApiNameSnake,
  ApiPort,
}: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/requests"),
    filename = "User.tsx",
    content = `/**
 * Requests to the auth app for the current user: sign in, register, sign out, update and OAuth.
 *
 * @module requests/User
 * @example
 * \`\`\`ts
 * import { loginUser, requestCurrentUser } from "@requests/User";
 * await loginUser({ email, password }, dispatch);
 * \`\`\`
 */
import type { Dispatch } from "redux";
import { setUserdata } from "../state/User";
import { registerRefresh, withSlash, Request } from "./index";
import type { requestAPIinterface, RequestError } from "./index";
import type { User } from "../state/User";
import type {
  UserResponse,
  CountUserResponse,
  PartialUserResponse,
} from "./UserResponse";

const AUTH_URL = withSlash(
  (import.meta as any).env["VITE_UI_AUTH_URL"] || "http://localhost:${ApiPort || 4001}",
);

/**
 * Auth requests go through the shared request core (tracked in requestsStore) and
 * keep the auth app's session cookie, so they always send credentials
 */
const authAPI = <T = any,>(details: requestAPIinterface, dispatch?: Dispatch) =>
  Request.API<T>(
    {
      baseUrl: AUTH_URL,
      ...details,
      options: { credentials: "include", ...details.options },
    },
    dispatch,
  );

const authRequest = (
  route: string,
  options: RequestInit,
  dispatch: Dispatch,
  name: string,
  callback?: (data: any) => void,
) => authAPI({ name, route: \`api/\${route}\`, options, callback }, dispatch);

// ** IMMUTABLE User REQUEST_API 2484e23c-edf7-4244-b522-d3cbeb0f57f8 **
const requestCurrentUser = (dispatch: Dispatch) => {
  return authRequest(
    "users/settings",
    { method: "GET" },
    dispatch,
    "fetchCurrentUser",
    (res: any) => {
      if (res.data) {
        dispatch(setUserdata(res.data));
      }
    },
  ) as Promise<UserResponse>;
};
// ** IMMUTABLE User REQUEST_API 2484e23c-edf7-4244-b522-d3cbeb0f57f8 **

// ** IMMUTABLE User REQUEST_API d608eb42-1848-4a4c-a9f7-315cb6294541 **
const updateUser = (user: User, dispatch: Dispatch) =>
  authRequest(
    "users/settings",
    {
      method: "PUT",
      body: JSON.stringify(user),
    },
    dispatch,
    "updateUser",
    (_data: any) => null,
  ) as Promise<PartialUserResponse>;
// ** IMMUTABLE User REQUEST_API d608eb42-1848-4a4c-a9f7-315cb6294541 **

// ** IMMUTABLE User REQUEST_API a1b2c3d4-e5f6-7890-abcd-ef1234567890 **
const loginUser = (
  credentials: { email: string; password: string },
  dispatch: Dispatch,
) =>
  authRequest(
    "users/log_in",
    {
      method: "POST",
      body: JSON.stringify({ user: credentials }),
    },
    dispatch,
    "loginUser",
    (res: any) => {
      if (res.data) dispatch(setUserdata(res.data));
    },
  ) as Promise<UserResponse>;
// ** IMMUTABLE User REQUEST_API a1b2c3d4-e5f6-7890-abcd-ef1234567890 **

// ** IMMUTABLE User REQUEST_API b2c3d4e5-f6a7-8901-bcde-f12345678901 **
/** An invitation token joins the new user to the account it is for */
const registerUser = (
  userData: { email: string; password: string },
  dispatch: Dispatch,
  invitation?: string | null,
) =>
  authRequest(
    "users/register",
    {
      method: "POST",
      body: JSON.stringify({ user: userData, ...(invitation ? { invitation } : {}) }),
    },
    dispatch,
    "registerUser",
    (res: any) => {
      if (res.data) dispatch(setUserdata(res.data));
    },
  ) as Promise<UserResponse>;
// ** IMMUTABLE User REQUEST_API b2c3d4e5-f6a7-8901-bcde-f12345678901 **

// ** IMMUTABLE User REQUEST_API c3d4e5f6-g7h8-9012-cdef-012345678901 **
const logoutUser = (dispatch: Dispatch) =>
  authRequest(
    "users/log_out",
    {
      method: "DELETE",
    },
    dispatch,
    "logoutUser",
    () => {
      dispatch(setUserdata(null as any));
    },
  ) as Promise<CountUserResponse>;
// ** IMMUTABLE User REQUEST_API c3d4e5f6-g7h8-9012-cdef-012345678901 **

// ** IMMUTABLE User REQUEST_API d4e5f6g7-h8i9-0123-def0-123456789012 **
type OAuthProvider = { name: string; label: string };

/** Only providers with configured keys come back, so an empty list hides OAuth entirely */
const requestOAuthProviders = (): Promise<OAuthProvider[]> =>
  authAPI({ name: "fetchOAuthProviders", route: "api/oauth/providers" })
    .then(({ data }) => data || [])
    .catch(() => []);

/** With a link token from the account page the provider account is linked, not signed in to */
const initiateOAuth = (
  provider: string,
  redirectTo?: string,
  link?: string,
) => {
  const redirectUrl = redirectTo || window.location.origin + window.location.pathname,
    params = new URLSearchParams({
      redirect_to: redirectUrl,
      popup: "true",
      ...(link ? { link } : {}),
    }),
    oauthUrl = new URL(\`oauth/\${provider}?\${params.toString()}\`, AUTH_URL).href,
    width = 600,
    height = 700,
    left = Math.round((window.screen.width - width) / 2),
    top = Math.round((window.screen.height - height) / 2),
    features = [
      \`width=\${width}\`,
      \`height=\${height}\`,
      \`left=\${left}\`,
      \`top=\${top}\`,
      \`toolbar=no\`,
      \`menubar=no\`,
      \`location=no\`,
      \`status=no\`,
      \`resizable=yes\`,
      \`scrollbars=yes\`,
    ].join(","),
    popup = window.open(oauthUrl, "oauth_popup", features);

  if (popup) {
    const checkClosed = setInterval(() => {
      if (popup.closed) {
        clearInterval(checkClosed);
      }
    }, 500);

    setTimeout(
      () => {
        clearInterval(checkClosed);
      },
      5 * 60 * 1000,
    );
  }
};
// ** IMMUTABLE User REQUEST_API d4e5f6g7-h8i9-0123-def0-123456789012 **

// ** IMMUTABLE User REQUEST_API 5b0e7c1a-refresh-access-token **
const REFRESH_RETRY_MS = 300;

/** The session keeps its account on the server, so a refresh sends no body and keeps it */
/** keepalive: a page reload mid-request would lose the new refresh cookie, with the old one spent */
const tokenRequest = (dispatch: Dispatch, body?: object) =>
  authAPI<{ expires_in: number }>(
    {
      name: "refreshAccessToken",
      route: "api/users/token",
      options: {
        method: "POST",
        keepalive: true,
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      skipRefresh: true,
    },
    dispatch,
  );

const ROTATED_BY_PARALLEL_REFRESH = 409;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks once more when a parallel refresh spent the cookie: the browser has the new one by then */
const retryAfterRotation = <Answer,>(request: () => Promise<Answer>): Promise<Answer> =>
  request().catch((error: RequestError) => {
    if (error.status !== ROTATED_BY_PARALLEL_REFRESH) throw error;
    return wait(REFRESH_RETRY_MS).then(request);
  });

const refreshAccessToken = (dispatch: Dispatch): Promise<boolean> =>
  retryAfterRotation(() => tokenRequest(dispatch)).then(
    () => true,
    () => false,
  );

/**
 * Moves the session to an account (null: back to the default one). The server signs it into the
 * access cookie; the user is then reloaded, so the store shows what the server now reports.
 */
const switchAccount = (
  dispatch: Dispatch,
  accountId: string | null,
  { includeSubAccounts = false }: { includeSubAccounts?: boolean } = {},
) =>
  retryAfterRotation(() =>
    tokenRequest(dispatch, {
      account_id: accountId,
      scope: includeSubAccounts ? "subtree" : "self",
    }),
  ).then(() => requestCurrentUser(dispatch));

const restoreSession = (dispatch: Dispatch): Promise<boolean> =>
  requestCurrentUser(dispatch).then(
    () => true,
    () => false,
  );

type AuthStore = { dispatch: Dispatch };

const connectAuth = (store: AuthStore) => {
  registerRefresh(() => refreshAccessToken(store.dispatch));
  return restoreSession(store.dispatch);
};
// ** IMMUTABLE User REQUEST_API 5b0e7c1a-refresh-access-token **

export {
  AUTH_URL,
  authAPI,
  requestCurrentUser,
  updateUser,
  loginUser,
  registerUser,
  logoutUser,
  initiateOAuth,
  requestOAuthProviders,
  refreshAccessToken,
  switchAccount,
  restoreSession,
  connectAuth,
};
export type { OAuthProvider };
`;

  return generateFile({ dir, filename, content }, "add_auth_user_requests");
};

/** refreshAccessToken: the cookie trade, the account switch it sends, the 409 retry, and a failed refresh */
const add_auth_user_refresh_test = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/requests"),
    content = `import { refreshAccessToken, restoreSession, connectAuth, switchAccount } from "./User";
import { setUserdata } from "../state/User";

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const user = { id: "1", email: "a@example.com" };

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("refreshes the HttpOnly access cookie and dispatches no token", async () => {
  const dispatch = vi.fn(),
    fetchMock = vi.fn().mockResolvedValue(json(200, { expires_in: 900 }));
  vi.stubGlobal("fetch", fetchMock);

  await expect(refreshAccessToken(dispatch)).resolves.toBe(true);
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "include" });
  expect(JSON.stringify(dispatch.mock.calls)).not.toContain("v4.public");
});

it("refreshes with no body; a switch sends the account, then reloads the user", async () => {
  const fetchMock = vi.fn(async () => json(200, { expires_in: 900, data: user })),
    body = (call: number) => (fetchMock.mock.calls[call] as any)[1].body;
  vi.stubGlobal("fetch", fetchMock);

  await refreshAccessToken(vi.fn());
  expect(body(0)).toBeUndefined();

  await switchAccount(vi.fn(), "a1", { includeSubAccounts: true });
  expect(JSON.parse(body(1))).toEqual({ account_id: "a1", scope: "subtree" });
  expect(String(fetchMock.mock.calls[2][0])).toContain("api/users/settings");
  expect(Object.keys(localStorage)).toEqual([]);
});

it("retries once after a 409 from a parallel rotation", async () => {
  const dispatch = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(json(409, { error: "Refresh token already rotated" }))
      .mockResolvedValueOnce(json(200, { expires_in: 900 })),
  );

  await expect(refreshAccessToken(dispatch)).resolves.toBe(true);
});

it("switches the account after a parallel rotation, and outlives a page reload", async () => {
  const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(409, { error: "Refresh token already rotated" }))
      .mockResolvedValueOnce(json(200, { expires_in: 900 }))
      .mockResolvedValueOnce(json(200, { data: user })),
    sent = (call: number) => fetchMock.mock.calls[call][1];
  vi.stubGlobal("fetch", fetchMock);

  await switchAccount(vi.fn(), "a1");
  expect(sent(1)).toEqual(sent(0));
  expect(sent(1)).toMatchObject({ body: expect.stringContaining("a1"), keepalive: true });
});

it("answers false when the refresh cookie is gone", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: "Not authenticated" })));

  await expect(refreshAccessToken(vi.fn())).resolves.toBe(false);
});

it("restores the signed-in user's settings on boot", async () => {
  const dispatch = vi.fn(),
    fetchMock = vi.fn().mockResolvedValue(json(200, { data: user }));
  vi.stubGlobal("fetch", fetchMock);

  await expect(restoreSession(dispatch)).resolves.toBe(true);
  expect(String(fetchMock.mock.calls[0][0])).toContain("api/users/settings");
  expect(dispatch).toHaveBeenCalledWith(setUserdata(user as never));
});

it("refreshes an expired access cookie on boot, then loads the user", async () => {
  const dispatch = vi.fn(),
    fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: "Not authenticated" }))
      .mockResolvedValueOnce(json(200, { expires_in: 900 }))
      .mockResolvedValueOnce(json(200, { data: user }));
  vi.stubGlobal("fetch", fetchMock);

  await expect(connectAuth({ dispatch })).resolves.toBe(true);
  expect(String(fetchMock.mock.calls[1][0])).toContain("api/users/token");
  expect(dispatch).toHaveBeenCalledWith(setUserdata(user as never));
});

it("stays signed out with no cookies", async () => {
  const dispatch = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: "Not authenticated" })));

  await expect(connectAuth({ dispatch })).resolves.toBe(false);
  expect(dispatch).not.toHaveBeenCalledWith(setUserdata(user as never));
});
`;

  return generateFile(
    { dir, filename: "User.refresh.test.ts", content },
    "add_auth_user_refresh_test",
  );
};

const add_auth_user_response = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/requests"),
    filename = "UserResponse.tsx",
    content = `/**
 * Types for the auth app's user responses.
 *
 * @module requests/UserResponse
 * @example
 * \`\`\`ts
 * import type { UserResponse } from "@requests/UserResponse";
 * const user: UserResponse = await res.json();
 * \`\`\`
 */
// ** IMMUTABLE User API_RESPONSE cd4e6565-45ea-4e2b-b332-81a692d67add **
import type { User } from "../state/User";

type BaseQuery = { query?: Record<string, any> };

type UserResponse = BaseQuery & { data: User | User[]; count?: number };

type CountUserResponse = { success_count: number; fail_count: number };

type PartialUserResponse = BaseQuery & {
  success_count: number;
  fail_count: number;
  data: User[];
  failed: any[];
};

type AllUserResponse = UserResponse | CountUserResponse | PartialUserResponse;

export type { UserResponse, CountUserResponse, PartialUserResponse, AllUserResponse };
// ** IMMUTABLE User API_RESPONSE cd4e6565-45ea-4e2b-b332-81a692d67add **
`;

  return generateFile({ dir, filename, content }, "add_auth_user_response");
};

const add_auth_user_state = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/state"),
    filename = "User.tsx",
    content = `/**
 * Redux slice for the signed-in user as the server reports it, with its selectors. It holds no token
 * and no account of its own: the current account is the one /users/settings says the session is in.
 *
 * @module state/User
 * @example
 * \`\`\`ts
 * import { UserReducer, selectUserdata } from "@state/User";
 * const user = selectUserdata(store.getState());
 * \`\`\`
 */
import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";

// ** IMMUTABLE Account TYPEDEF a7c32642-db39-4182-b0b6-fbbe96ce9785 **
type Account = {
  id: string | null;
  name: string | null;
  parent_account_id: string | null;
  owner_id: string | null;
  depth: number;
  /** The signed-in user's role: their own, or the nearest one inherited from above */
  role: "owner" | "member";
  /** The signed-in user holds account_admin here */
  admin: boolean;
  inherited: boolean;
  master_account: Account | null;
  parent_accounts: Account[] | null;
  access_tags: Record<string, any>[] | null;
  inserted_at: string | null;
  updated_at: string | null;
};
// ** IMMUTABLE Account TYPEDEF a7c32642-db39-4182-b0b6-fbbe96ce9785 **

// ** IMMUTABLE User TYPEDEF 75232642-db39-4182-b0b6-fbbe96ce9785 **
type User = {
  id: string | null;
  email: string | null;
  confirmed_at: string | null;
  access_tags: Record<string, any>[] | null;
  accounts: Account[] | null;
  /** The account the session's access token is signed for, as /users/settings reports it */
  current_account_id?: string | null;
  /** subtree: reads reach the accounts under the current one */
  account_scope?: "self" | "subtree" | null;
  inserted_at: string | null;
  updated_at: string | null;
};
// ** IMMUTABLE User TYPEDEF 75232642-db39-4182-b0b6-fbbe96ce9785 **

// ** IMMUTABLE User APPSTATE 5f91e83a-2224-4eef-a1f2-cdc4f5863fba **
interface UserStoreState {
  userdata: User | null;
}
// ** IMMUTABLE User APPSTATE 5f91e83a-2224-4eef-a1f2-cdc4f5863fba **

// ** IMMUTABLE User INITIAL_APPSTATE e3c55e4a-8283-4d3a-a29e-8510132f832a **
const initialUserStoreStateState: UserStoreState = {
  userdata: null,
};
// ** IMMUTABLE User INITIAL_APPSTATE e3c55e4a-8283-4d3a-a29e-8510132f832a **

const userSlice = createSlice({
  name: "User",
  initialState: initialUserStoreStateState,
  reducers: {
    // ** IMMUTABLE User REDUCER f65d0bf8-fd5f-434c-bbeb-0d897d641d45 **
    setUserdata(state: UserStoreState, action: PayloadAction<User>) {
      state.userdata = action.payload;
    },
    // ** IMMUTABLE User REDUCER f65d0bf8-fd5f-434c-bbeb-0d897d641d45 **
  },
});
const UserReducer = userSlice.reducer;

// ** IMMUTABLE User SELECTOR 1311feef-8b6f-4a8d-87e7-3090e82916da **
const selectUserdata = (state: GenericAppState) => state.UserStore.userdata;
// ** IMMUTABLE User SELECTOR 1311feef-8b6f-4a8d-87e7-3090e82916da **

const noAccounts: Account[] = [];
const selectAccounts = (state: GenericAppState): Account[] =>
  state.UserStore.userdata?.accounts || noAccounts;
const selectIncludeSubAccounts = (state: GenericAppState) =>
  state.UserStore.userdata?.account_scope === "subtree";
/** The server's current account: the store keeps a copy of what /users/settings reports, nothing more */
const selectCurrentAccount = (state: GenericAppState) =>
  selectAccounts(state).find(({ id }) => id === state.UserStore.userdata?.current_account_id) ||
  null;

/** Ids of every listed account beneath the given one */
const descendantIds = (accounts: Account[], parent: string): string[] =>
  accounts
    .filter(({ id, parent_account_id }) => !!id && parent_account_id === parent)
    .flatMap(({ id }) => [id as string, ...descendantIds(accounts, id as string)]);

// ** IMMUTABLE User GENERIC_APPSTATE 6a5d9da8-b06b-4d18-8da6-d2e26d40887c **
interface GenericAppState {
  UserStore: UserStoreState;
  [key: string]: any;
}
// ** IMMUTABLE User GENERIC_APPSTATE 6a5d9da8-b06b-4d18-8da6-d2e26d40887c **

const { setUserdata } = userSlice.actions;
export { setUserdata };
export { selectAccounts, selectCurrentAccount, selectIncludeSubAccounts, descendantIds };
export type { User, Account, UserStoreState, GenericAppState };
export { initialUserStoreStateState, UserReducer, selectUserdata };
export default userSlice;
`;

  return generateFile({ dir, filename, content }, "add_auth_user_state");
};

const add_auth_user_state_test = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/state"),
    filename = "User.test.tsx",
    content = `import userSlice, {
  descendantIds,
  setUserdata,
  selectCurrentAccount,
  selectIncludeSubAccounts,
  selectUserdata,
  initialUserStoreStateState,
  type Account,
  type User,
} from "./User";

beforeEach(() => localStorage.clear());

// ** IMMUTABLE User REDUCER TEST f343e76a-d7db-4ece-bf87-36883c03c149 **
it("setUserdata(state: UserStoreState, action: PayloadAction<User>", () => {
  const user: User = {
      id: "test-id",
      email: "test@example.com",
      confirmed_at: null,
      access_tags: [],
      accounts: [],
      inserted_at: null,
      updated_at: null,
    },
    state = userSlice.reducer(initialUserStoreStateState, setUserdata(user));
  expect(state.userdata).toEqual(user);
});
// ** IMMUTABLE User REDUCER TEST f343e76a-d7db-4ece-bf87-36883c03c149 **

// ** IMMUTABLE User REDUCER TEST f1b784e1-cd6e-49c9-9ba7-9a1dd12e4a96 **
it("holds no auth token and no account of its own: only what the server reports", () => {
  expect(Object.keys(initialUserStoreStateState)).toEqual(["userdata"]);
});
// ** IMMUTABLE User REDUCER TEST f1b784e1-cd6e-49c9-9ba7-9a1dd12e4a96 **

const account = (id: string, parent_account_id: string | null = null) =>
    ({ id, name: id, parent_account_id, role: "owner" }) as Account,
  withUser = (user: Partial<User>) =>
    userSlice.reducer(initialUserStoreStateState, setUserdata({ id: "u1", ...user } as User)),
  state = (store: ReturnType<typeof withUser>) => ({ UserStore: store });

it("the current account and sub-accounts are the server's, and nothing is stored", () => {
  const store = withUser({
    accounts: [account("a"), account("b")],
    current_account_id: "b",
    account_scope: "subtree",
  });
  expect(selectCurrentAccount(state(store))?.id).toBe("b");
  expect(selectIncludeSubAccounts(state(store))).toBe(true);
  expect(selectCurrentAccount(state(withUser({ accounts: [account("a")] })))).toBeNull();
  expect(Object.keys(localStorage)).toEqual([]);
});

it("descendantIds walks every level", () => {
  expect(descendantIds([account("a"), account("b", "a"), account("c", "b")], "a")).toEqual([
    "b",
    "c",
  ]);
});

// ** IMMUTABLE User SELECTOR TEST 82c1b7e6-2f10-43c0-a09e-c0fdeed85c01 **
it("selectUserdata = (state: GenericAppState)", () => {
  const user: User = {
      id: "test-id",
      email: "test@example.com",
      confirmed_at: null,
      access_tags: [],
      accounts: [],
      inserted_at: null,
      updated_at: null,
    },
    state = userSlice.reducer(initialUserStoreStateState, setUserdata(user)),
    selectedUserdata = selectUserdata({ UserStore: state });
  expect(selectedUserdata).toEqual(user);
});
// ** IMMUTABLE User SELECTOR TEST 82c1b7e6-2f10-43c0-a09e-c0fdeed85c01 **
`;

  return generateFile({ dir, filename, content }, "add_auth_user_state_test");
};

export {
  add_auth_user_requests,
  add_auth_user_response,
  add_auth_user_state,
  add_auth_user_state_test,
  add_auth_user_refresh_test,
};
