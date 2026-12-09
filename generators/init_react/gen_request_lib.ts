/**
 * Writes the shared request library: Request.API and the requests slice that tracks each request and its loading state.
 *
 * @module generators/init_react/gen_request_lib
 * @example
 * ```ts
 * import { gen_request_lib } from "@/generators/init_react/gen_request_lib";
 * gen_request_lib(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

// Request.API is the one path for UI requests: the requests store tracks each
// call, it resolves the full typed response body, and failures reject with the server error.
// The in-memory token and the 401 refresh-and-retry, with fetch stubbed
const requestLibTest = `import { Request, registerAuth, readToken } from "./index";

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
  registerAuth({ read: () => null, refresh: () => Promise.resolve(null) });
});

it("keeps no token in localStorage and sends credentials", async () => {
  const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true })),
    sent = () => fetchMock.mock.calls[0][1];
  vi.stubGlobal("fetch", fetchMock);
  registerAuth({ read: () => "v4.public.mem", refresh: () => Promise.resolve(null) });

  await Request.API({ name: "get", route: "things" });

  expect(sent().credentials).toBe("include");
  expect(sent().headers.Authorization).toBe("Bearer v4.public.mem");
  expect(readToken()).toBe("v4.public.mem");
  expect(Object.keys(localStorage)).toEqual([]);
});

it("refreshes once on a 401 and retries with the new token", async () => {
  const tokens = { current: "expired" },
    fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: "Not authenticated" }))
      .mockResolvedValueOnce(json(200, { data: 1 }));
  vi.stubGlobal("fetch", fetchMock);
  registerAuth({
    read: () => tokens.current,
    refresh: () => Promise.resolve((tokens.current = "fresh")),
  });

  await expect(Request.API({ name: "get", route: "things" })).resolves.toEqual({ data: 1 });
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer fresh");
});

it("gives up with the 401 when the refresh fails", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: "Not authenticated" })));
  registerAuth({ read: () => null, refresh: () => Promise.resolve(null) });

  await expect(Request.API({ name: "get", route: "things" })).rejects.toMatchObject({ status: 401 });
});

it("does not refresh a request that skips it", async () => {
  const refresh = vi.fn().mockResolvedValue("fresh");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, {})));
  registerAuth({ read: () => null, refresh });

  await expect(Request.API({ name: "token", route: "t", skipRefresh: true })).rejects.toBeTruthy();
  expect(refresh).not.toHaveBeenCalled();
});
`;

const gen_request_lib = async ({ LibDir }: AppData) => {
  const dir = join(LibDir, "lib/typescript/requests"),
    content = `/**
 * The request library every generated request uses: the API URL, the auth token, fetch options
 * and errors, and a Redux slice that tracks each request while it loads.
 *
 * @module requests
 * @example
 * \`\`\`ts
 * import { Request, isLoading } from "@requests/index";
 * const loading = isLoading(state, "getPosts");
 * \`\`\`
 */
import type { Dispatch } from "redux";
import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";

const env = (import.meta as any).env || {};

// Base URLs end in "/" so relative routes resolve under them
const withSlash = (url: string) => url.replace(/\\/?$/, "/");
const API_URL = withSlash(
  env["VITE_UI_API_URL"] || "http://localhost:4000/api/",
);

interface GenericAppState {
  requestsStore: RequestsStoreState;
  [key: string]: any;
}

type AppRequest = {
  name: string;
  request: Promise<any>;
  details: requestAPIinterface;
};

interface RequestsStoreState {
  activeRequests: {
    [key: string]: object;
  };
}

const initialRequestsState: RequestsStoreState = {
  activeRequests: {},
};

const requestSlice = createSlice({
  name: "requests",
  initialState: initialRequestsState,
  reducers: {
    addRequest(
      state: RequestsStoreState,
      { payload }: PayloadAction<AppRequest>,
    ) {
      state.activeRequests[payload.name] = payload.request;
    },
    completeRequest(
      state: RequestsStoreState,
      { payload }: PayloadAction<string>,
    ) {
      delete state.activeRequests[payload];
    },
  },
});
const requestReducer = requestSlice.reducer;

const isLoading = (state: GenericAppState, key: string | null = null) => {
  const requests = state.requestsStore.activeRequests;
  return key ? !!requests[key] : !!Object.keys(requests).length;
};

type requestAPIinterface = {
  name: string;
  route: string;
  options?: RequestInit;
  callback?: Function;
  // Defaults to the app API; another app's requests pass its URL
  baseUrl?: string;
  // Skips the refresh-and-retry on a 401 (the refresh request itself sets this)
  skipRefresh?: boolean;
};

type RequestError = Error & { status?: number; data?: any };

// The access token lives only in memory (Redux), never in localStorage: an XSS script finds
// no long-lived secret to steal. Auth registers where to read it and how to refresh it from
// the HttpOnly refresh cookie; until then requests go out without a token.
type AuthSource = { read: () => string | null; refresh: () => Promise<string | null> };

const noAuth: AuthSource = { read: () => null, refresh: () => Promise.resolve(null) };

// One slot, written once at startup by registerAuth: the token itself stays in Redux
const authSlot: { source: AuthSource } = { source: noAuth };

const registerAuth = (source: AuthSource) => {
  authSlot.source = source;
};

// The current access token for API requests and socket connections
const readToken = () => authSlot.source.read();

const authHeaders = (): Record<string, string> => {
  const token = readToken();
  return token ? { Authorization: \`Bearer \${token}\` } : {};
};

// Credentials go with every request so the auth app sees its refresh cookie
const defaultOptions: RequestInit = {
  method: "GET",
  credentials: "include",
  headers: {
    "Content-Type": "application/json",
  },
};

// A shallow merge: only headers nest, and a deep merge would copy every request body
const requestOptions = (options: RequestInit = {}): RequestInit => ({
  ...defaultOptions,
  ...options,
  headers: {
    ...(defaultOptions.headers as Record<string, string>),
    ...authHeaders(),
    ...(options.headers as Record<string, string>),
  },
});

// Validation errors arrive as { field: [messages] }; show the first as "field message"
const fieldError = (errors?: Record<string, string[]>) =>
  errors &&
  Object.entries(errors)
    .map(([field, messages]) => \`\${field.replace(/_/g, " ")} \${messages[0]}\`)
    .shift();

const parseBody = (res: Response) =>
  res.text().then((text) => {
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return text;
    }
  });

const requestError = (res: Response, data: any): RequestError =>
  Object.assign(
    new Error(
      data?.error ||
        fieldError(data?.errors) ||
        \`\${res.status} \${res.statusText}\`,
    ),
    { status: res.status, data },
  );

const checked = (res: Response) =>
  parseBody(res).then((data) => {
    if (!res.ok) throw requestError(res, data);
    return data;
  });

const send = ({ route, options, baseUrl = API_URL }: requestAPIinterface) =>
  fetch(new URL(route, baseUrl), requestOptions(options));

// An expired access token answers 401: refresh it once from the cookie, then retry
const sendWithRefresh = (details: requestAPIinterface) =>
  send(details).then((res) =>
    res.status !== 401 || details.skipRefresh
      ? res
      : authSlot.source.refresh().then((token) => (token ? send(details) : res)),
  );

// Every request runs through here so the requests store can track it.
// Resolves the full response body, which the generated *Response types describe.
const API = <T = any,>(details: requestAPIinterface, dispatch?: Dispatch) => {
  const { name, callback } = details,
    request: Promise<T> = sendWithRefresh(details)
    .then(checked)
    .then((data) => {
      if (callback) callback(data);
      return data;
    })
    .finally(() => dispatch?.(completeRequest(name)));

  dispatch?.(addRequest({ name, details, request }));
  return request;
};

const Request = { API };

const dispatchSingle =
  <T,>(dispatch: Dispatch, action: (data: T) => { type: string }) =>
  (res: { data: T | T[] }) =>
    Array.isArray(res.data) ? null : dispatch(action(res.data));

type BaseQuery = { query?: Record<string, any> };

type ApiResponse<T> = BaseQuery & { data: T | T[]; count?: number };

type CountResponse = { success_count: number; fail_count: number };

type PartialResponse<T> = BaseQuery & CountResponse & { data: T[]; failed: any[] };

type AnyApiResponse<T> = ApiResponse<T> | CountResponse | PartialResponse<T>;

export { readToken, registerAuth, withSlash, API_URL, dispatchSingle };
export type { AuthSource };
export type { ApiResponse, CountResponse, PartialResponse, AnyApiResponse };

export const { addRequest, completeRequest } = requestSlice.actions;
export type {
  AppRequest,
  RequestsStoreState,
  requestAPIinterface,
  RequestError,
  GenericAppState,
};
export { initialRequestsState, requestReducer, isLoading, Request };
export default requestSlice;
`;

  return Promise.all([
    generateFile({ dir, filename: "index.tsx", content }, "gen_request_lib"),
    generateFile({ dir, filename: "index.test.ts", content: requestLibTest }, "gen_request_lib"),
  ]);
};

export { gen_request_lib };
