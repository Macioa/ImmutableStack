/**
 * Writes the UI side of <App>.AssetStream: the download manager (imm_asset_stream_ts) on the request
 * library's own fetch, and the slice that holds each download's progress.
 *
 * @module generators/init_react/gen_asset_stream_lib
 * @example
 * ```ts
 * import { gen_asset_stream_lib } from "@/generators/init_react/gen_asset_stream_lib";
 * await gen_asset_stream_lib(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { has_asset_stream } from "@/readers/has_asset_stream";

const requests = `/**
 * Downloads files kept by AssetStream on the server: by priority, resumed after a lost connection,
 * and downloaded once. Its progress is in the store (@state/assetStream).
 *
 * @module requests/assetStream
 * @example
 * \`\`\`ts
 * import { assets } from "@requests/assetStream";
 * const file = await assets.request("report-42", { priority: 1 });
 * const again = await assets.request("report-42", { force: true });
 * \`\`\`
 */
import type { Dispatch } from "redux";
import { createAssetStream, httpGrant } from "imm_asset_stream_ts";
import { API_URL, retryOnceAfterAccessRefresh } from "./index";
import { assetEvent } from "../state/assetStream";

type AssetStreamStore = {
  dispatch: Dispatch;
  getState: () => any;
  subscribe: (listener: () => void) => () => void;
};

/** The API's own fetch, so an expired sign-in is refreshed before a download gives up */
const apiFetch = (url: RequestInfo | URL, { method, body, signal }: RequestInit = {}) =>
  retryOnceAfterAccessRefresh({
    name: "assetGrant",
    route: String(url),
    options: { method, body, signal },
  });

const assets = createAssetStream({
  requestGrant: httpGrant({ url: \`\${API_URL}assets/grants\`, fetch: apiFetch as typeof fetch }),
});

const signedInUser = ({ getState }: AssetStreamStore): string | null =>
  getState().UserStore?.userdata?.id ?? null;

/** Puts downloads in the store, and drops every file once its reader signs out */
const connectAssetStream = (store: AssetStreamStore) => {
  const reader = { id: signedInUser(store) };

  assets.subscribe((event) => store.dispatch(assetEvent(event)));

  return store.subscribe(() => {
    const { id } = reader;
    reader.id = signedInUser(store);
    if (id && id !== reader.id) assets.clear();
  });
};

export { assets, connectAssetStream };
`;

const requestsTest = `import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { assets, connectAssetStream } from "./assetStream";
import { registerRefresh } from "./index";
import { assetStreamReducer, selectAsset } from "../state/assetStream";

const GRANT = {
  asset_id: "report-42",
  variant: "original",
  revision: "r1",
  etag: '"e1"',
  size: 5,
  content_type: "text/plain",
  resumable: true,
  via: "server",
  url: "/assets/stream",
  token: "t1",
  expires_at: "2099-01-01T00:00:00Z",
};

const answerOf = (url: string, body: BodyInit, init: ResponseInit) =>
  Object.defineProperty(new Response(body, init), "url", { value: url });

const grantAnswer = (url: string, status = 200) =>
  answerOf(url, JSON.stringify(status === 200 ? GRANT : {}), { status });

const answer = (url: string) =>
  url.endsWith("/grants")
    ? grantAnswer(url)
    : answerOf(url, "hello", { status: 200, headers: { etag: GRANT.etag } });

const userReducer = (state: any = { userdata: { id: "1" } }, { type }: { type: string }) =>
  type === "signOut" ? { userdata: null } : state;

const connectedStore = () => {
  const store = configureStore({
    reducer: combineReducers({ assetStream: assetStreamReducer, UserStore: userReducer }),
  });
  connectAssetStream(store);
  return store;
};

afterEach(async () => {
  await assets.clear();
  vi.unstubAllGlobals();
  registerRefresh(() => Promise.resolve(false));
});

it("downloads a file once and keeps its progress in the store", async () => {
  const fetchMock = vi.fn(async (url: string | URL) => answer(String(url))),
    store = connectedStore();
  vi.stubGlobal("fetch", fetchMock);

  expect(await (await assets.request("report-42")).text()).toBe("hello");
  await assets.request("report-42");

  expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
    "/api/assets/grants",
    "/assets/stream",
  ]);
  expect(selectAsset("report-42")(store.getState())).toMatchObject({ status: "done", progress: 1 });
});

it("refreshes an expired sign-in before it gives up", async () => {
  const fetchMock = vi.fn(async (url: string | URL) => answer(String(url))),
    refresh = vi.fn().mockResolvedValue(true);
  fetchMock.mockImplementationOnce(async (url) => grantAnswer(String(url), 401));
  vi.stubGlobal("fetch", fetchMock);
  registerRefresh(refresh);

  await assets.request("report-42");
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("drops every file when the reader signs out", async () => {
  const fetchMock = vi.fn(async (url: string | URL) => answer(String(url))),
    store = connectedStore();
  vi.stubGlobal("fetch", fetchMock);

  await assets.request("report-42");
  store.dispatch({ type: "signOut" });
  expect(selectAsset("report-42")(store.getState())).toBeUndefined();

  await assets.request("report-42");
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
`;

const state = `/**
 * The status of every asset download, as plain data. The files themselves stay outside Redux.
 *
 * @module state/assetStream
 * @example
 * \`\`\`tsx
 * const download = useSelector(selectAsset("report-42"));
 * <progress value={download?.progress ?? 0} />;
 * \`\`\`
 */
import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import { emptyView, reduceView } from "imm_asset_stream_ts";
import type { AssetEvent, AssetView, AssetViewEntry } from "imm_asset_stream_ts";

interface GenericAppState {
  assetStream: AssetView;
  [key: string]: any;
}

const assetStreamSlice = createSlice({
  name: "assetStream",
  initialState: emptyView,
  reducers: {
    assetEvent: (view, { payload }: PayloadAction<AssetEvent>) => reduceView(view, payload),
  },
});

const assetStreamReducer = assetStreamSlice.reducer;

/** Undefined until the asset is requested. A variant's key is assetKey(id, { variant }) */
const selectAsset =
  (key: string) =>
  ({ assetStream }: GenericAppState): AssetViewEntry | undefined =>
    assetStream[key];

export const { assetEvent } = assetStreamSlice.actions;
export { assetStreamReducer, selectAsset };
export type { AssetView };
`;

/** Nothing in a project made before AssetStream, which add_ui leaves without it */
const gen_asset_stream_lib = async (appData: AppData) => {
  const { TypescriptDir } = appData;
  if (!has_asset_stream(appData)) return [];

  return generateFiles(
    [
      [join(TypescriptDir, "requests"), "assetStream.ts", requests],
      [join(TypescriptDir, "requests"), "assetStream.test.ts", requestsTest],
      [join(TypescriptDir, "state"), "assetStream.ts", state],
    ],
    "gen_asset_stream_lib",
  );
};

export { gen_asset_stream_lib };
