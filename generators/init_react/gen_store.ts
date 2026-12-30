/**
 * Writes the Redux store of a UI with its typed state, and AssetStream's downloads in it when the project
 * has them. A mobile app goes without: React Native's fetch can't stream a file.
 *
 * @module generators/init_react/gen_store
 * @example
 * ```ts
 * import { gen_store } from "@/generators/init_react/gen_store";
 * gen_store(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";
import { has_asset_stream } from "@/readers/has_asset_stream";

type StoreParts = { imports: string; stateType: string; reducer: string; connect: string };

const NO_ASSETS: StoreParts = { imports: "", stateType: "", reducer: "", connect: "" };

const assetStreamParts = (AppNameCamel: string): StoreParts => ({
  imports: `
import { connectAssetStream } from "@requests/assetStream";
import { assetStreamReducer } from "@state/assetStream";
import type { AssetView } from "@state/assetStream";`,
  stateType: `
    assetStream: AssetView;`,
  reducer: `
    assetStream: assetStreamReducer,`,
  connect: `connectAssetStream(${AppNameCamel}Store);

`,
});

const gen_store = async (
  appData: AppData,
  uiName: string = "ui",
  { assetStream = has_asset_stream(appData) }: { assetStream?: boolean } = {},
) => {
  const { AppNameCamel, AppNameSnake, AppDir } = appData,
    { imports, stateType, reducer, connect } = assetStream
      ? assetStreamParts(AppNameCamel)
      : NO_ASSETS,
    UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    storePath = join(UiDir, "/src/store"),
    content = `/**
 * The UI's Redux store: the requests slice plus the generated entity slices.
 *
 * @module ${AppNameSnake}_${uiName}/store
 * @example
 * \`\`\`tsx
 * <Provider store={${AppNameCamel}Store}><App /></Provider>; // the store module exports ${AppNameCamel}Store
 * \`\`\`
 */
import { configureStore, combineReducers } from "@reduxjs/toolkit";
import { requestReducer } from "@requests/index"; 
import type { RequestsStoreState } from "@requests/index";${imports}


type ${AppNameCamel}State = {
    requestsStore: RequestsStoreState;${stateType}
};

const ${AppNameCamel}Store = configureStore({
  reducer: combineReducers({
    requestsStore: requestReducer,${reducer}
  }),
      middleware: (getDefaultMiddleware) => getDefaultMiddleware({
    serializableCheck: {
      ignoredActionPaths: ['payload.details.callback', 'payload.request'],
      ignoredPaths: ["requestsStore.activeRequests"],
    },
  }),
});

${connect}export { ${AppNameCamel}Store };
export type { ${AppNameCamel}State };
        `;

  return generateFile({ dir: storePath, filename: "index.tsx", content }, "gen_store");
};

export { gen_store };
