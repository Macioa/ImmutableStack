/**
 * Writes the shared request library: Request.API (with optional query params), the page types and pageOf,
 * and the requests slice that tracks each request and its loading state.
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

/**
 * Request.API is the one path for UI requests: the requests store tracks each
 * call, it resolves the full typed response body, and failures reject with the server error.
 * The in-memory token and the 401 refresh-and-retry, with fetch stubbed
 */
const requestLibTest = `import { Request, registerRefresh } from "./index";

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  registerRefresh(() => Promise.resolve(false));
});

it("sends cookies, never an Authorization header, and stores nothing", async () => {
  const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true })),
    sent = () => fetchMock.mock.calls[0][1];
  vi.stubGlobal("fetch", fetchMock);

  await Request.API({ name: "get", route: "things" });

  expect(sent().credentials).toBe("include");
  expect(sent().headers.Authorization).toBeUndefined();
  expect(Object.keys(localStorage)).toEqual([]);
});

it("never sends account headers and refreshes nothing up front", async () => {
  const fetchMock = vi.fn(async () => json(200, {})),
    refresh = vi.fn().mockResolvedValue(true),
    headers = () => (fetchMock.mock.lastCall as any)[1].headers;
  vi.stubGlobal("fetch", fetchMock);
  registerRefresh(refresh);

  await Request.API({ name: "get", route: "things" });
  expect(refresh).not.toHaveBeenCalled();
  expect(headers()["X-Account-Id"]).toBeUndefined();
  expect(headers()["X-Account-Scope"]).toBeUndefined();
});

it("parallel 401s share one refresh", async () => {
  const refresh = vi.fn(
      () => new Promise<boolean>((resolve) => setTimeout(resolve, 5, true)),
    ),
    fetchMock = vi.fn(async () => json(200, {}));
  fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(401, {}));
  vi.stubGlobal("fetch", fetchMock);
  registerRefresh(refresh);

  await Promise.all([Request.API({ name: "a", route: "a" }), Request.API({ name: "b", route: "b" })]);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it("keeps request bodies out of the requests store", async () => {
  const dispatch = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, {})));

  await Request.API(
    {
      name: "login",
      route: "users/log_in",
      options: { method: "POST", body: JSON.stringify({ password: "secret" }) },
    },
    dispatch,
  );

  expect(JSON.stringify(dispatch.mock.calls[0][0].payload.details)).not.toContain("secret");
});

it("refreshes the cookie once on a 401 and retries", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(json(401, { error: "Not authenticated" }))
    .mockResolvedValueOnce(json(200, { data: 1 }));
  vi.stubGlobal("fetch", fetchMock);
  registerRefresh(() => Promise.resolve(true));

  await expect(Request.API({ name: "get", route: "things" })).resolves.toEqual({ data: 1 });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("gives up with the 401 when the refresh fails", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: "Not authenticated" })));

  await expect(Request.API({ name: "get", route: "things" })).rejects.toMatchObject({ status: 401 });
});

it("does not refresh a request that skips it", async () => {
  const refresh = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, {})));
  registerRefresh(refresh);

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
 * Request.API({ name: "getPosts", route: "posts", query: { page: 2 } });
 * \`\`\`
 */
import type { Dispatch } from "redux";
import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";

const env = (import.meta as any).env || {};

/** Base URLs end in "/" so relative routes resolve under them */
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
  /** Defaults to the app API; another app's requests pass its URL */
  baseUrl?: string;
  /** Skips the refresh-and-retry on a 401 (the refresh request itself sets this) */
  skipRefresh?: boolean;
  /** Query string params; only the ones given are sent, so the server defaults hold */
  query?: PageQuery & Record<string, string | number | undefined>;
};

/** Paging params a list request may send */
type PageQuery = { page?: number; page_size?: number };

/** Page details a paged list answers with */
type PageMeta = {
  page_number: number;
  page_size: number;
  total_entries: number;
  total_pages: number;
};

type RequestError = Error & { status?: number; data?: any };

/** Refreshes the access cookie; the session keeps its account on the server */
type Refresher = () => Promise<boolean>;

const registeredAccessRefresh: { refresh: Refresher; inFlight: Promise<boolean> | null } = {
  refresh: () => Promise.resolve(false),
  inFlight: null,
};

const registerRefresh = (refresh: Refresher) => {
  registeredAccessRefresh.refresh = refresh;
};

/** Requests that get a 401 together wait on one refresh, so a rotated cookie is never sent twice */
const sharedRefresh = (): Promise<boolean> => {
  const running =
    registeredAccessRefresh.inFlight ||
    registeredAccessRefresh.refresh().finally(() => {
      registeredAccessRefresh.inFlight = null;
    });
  registeredAccessRefresh.inFlight = running;
  return running;
};

const defaultOptions: RequestInit = {
  method: "GET",
  credentials: "include",
  headers: {
    "Content-Type": "application/json",
  },
};

/** A shallow merge: only headers nest, and a deep merge would copy every request body */
const requestOptions = (options: RequestInit = {}): RequestInit => ({
  ...defaultOptions,
  ...options,
  headers: {
    ...(defaultOptions.headers as Record<string, string>),
    ...(options.headers as Record<string, string>),
  },
});

/** Validation errors arrive as { field: message } or { field: [messages] }; show "field message" */
const fieldError = (errors?: Record<string, string | string[]>) =>
  errors &&
  Object.entries(errors)
    .map(([field, messages]) => \`\${field.replace(/_/g, " ")} \${[messages].flat()[0]}\`)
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

/** Adds the given query params to the URL, skipping empty ones */
const withQuery = (url: URL, query: requestAPIinterface["query"] = {}) => {
  Object.entries(query)
    .filter(([_, value]) => value !== undefined)
    .forEach(([key, value]) => url.searchParams.set(key, String(value)));
  return url;
};

const send = (details: requestAPIinterface) =>
  fetch(
    withQuery(new URL(details.route, details.baseUrl || API_URL), details.query),
    requestOptions(details.options),
  );

const retryOnceAfterAccessRefresh = (details: requestAPIinterface) =>
  send(details).then((res) =>
    res.status !== 401 || details.skipRefresh
      ? res
      : sharedRefresh().then((refreshed) => (refreshed ? send(details) : res)),
  );

const detailsWithoutBody = ({ name, route, baseUrl, options }: requestAPIinterface) => ({
  name,
  route,
  baseUrl,
  options: { method: options?.method ?? "GET" },
});

/**
 * Every request runs through here so the requests store can track it.
 * Resolves the full response body, which the generated *Response types describe.
 */
const API = <T = any,>(details: requestAPIinterface, dispatch?: Dispatch) => {
  const { name, callback } = details,
    request: Promise<T> = retryOnceAfterAccessRefresh(details)
    .then(checked)
    .then((data) => {
      if (callback) callback(data);
      return data;
    })
    .finally(() => dispatch?.(completeRequest(name)));

  dispatch?.(addRequest({ name, details: detailsWithoutBody(details), request }));
  return request;
};

const Request = { API };

const dispatchSingle =
  <T,>(dispatch: Dispatch, action: (data: T) => { type: string }) =>
  (res: { data: T | T[] }) =>
    Array.isArray(res.data) ? null : dispatch(action(res.data));

type BaseQuery = { query?: Partial<PageMeta> & { page?: PageMeta } & Record<string, any> };

const plainListPage = (query: BaseQuery["query"]) =>
  query?.total_pages ? (query as PageMeta) : null;

const pageOf = ({ query }: BaseQuery): PageMeta | null => query?.page ?? plainListPage(query);

type ApiResponse<T> = BaseQuery & { data: T | T[]; count?: number };

type CountResponse = { success_count: number; fail_count: number };

type PartialResponse<T> = BaseQuery & CountResponse & { data: T[]; failed: any[] };

type AnyApiResponse<T> = ApiResponse<T> | CountResponse | PartialResponse<T>;

export { registerRefresh, retryOnceAfterAccessRefresh, withSlash, API_URL, dispatchSingle, pageOf };
export type { PageQuery, PageMeta };
export type { Refresher };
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
