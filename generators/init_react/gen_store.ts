/**
 * Writes the Redux store of a UI with its typed state.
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

const gen_store = async (
  { AppNameCamel, AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    storePath = join(UiDir, "/src/store"),
    content = `/**
 * The UI's Redux store: the requests slice plus the generated entity slices.
 *
 * @module store
 * @example
 * \`\`\`tsx
 * import { Provider } from "react-redux";
 * import { ${AppNameCamel}Store } from "./store";
 * <Provider store={${AppNameCamel}Store}><App /></Provider>;
 * \`\`\`
 */
import { configureStore, combineReducers } from "@reduxjs/toolkit";
import { requestReducer } from "@requests/index"; 
import type { RequestsStoreState } from "@requests/index";


type ${AppNameCamel}State = {
    requestsStore: RequestsStoreState;
};

const ${AppNameCamel}Store = configureStore({
  reducer: combineReducers({
    requestsStore: requestReducer,
  }),
      middleware: (getDefaultMiddleware) => getDefaultMiddleware({
    serializableCheck: {
      ignoredActionPaths: ['payload.details.callback', 'payload.request'],
      ignoredPaths: ["requestsStore.activeRequests"],
    },
  }),
    // devTools: {
    // actionsDenylist: ['add_request', 'complete_request'],
    // },
});

export { ${AppNameCamel}Store };
export type { ${AppNameCamel}State };
        `;

  return generateFile({ dir: storePath, filename: "index.tsx", content }, "gen_store");
};

export { gen_store };
