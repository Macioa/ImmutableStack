/**
 * Starts the setup tasks every UI needs, whether made by init or by add_ui: its store, providers,
 * tests, demo components and the shared lib/typescript code.
 *
 * It returns the started tasks, not their results. The socket provider is injected once the redux
 * one is in.
 *
 * @module composite/init_react/shared_ui_tasks
 * @example
 * ```ts
 * import { shared_ui_tasks } from "@/composite/init_react/shared_ui_tasks";
 * await Promise.all(await shared_ui_tasks(appData, "admin"));
 * ```
 */
import { gen_demo_component_styles } from "../../generators/gen_react/demo_components/gen_demo_component_styles";
import { gen_demo_pager } from "../../generators/gen_react/demo_components/gen_demo_pager";
import { gen_theme } from "../../generators/gen_react/theme/gen_theme";
import { gen_index_html } from "../../generators/init_react/gen_index.html";
import {
  gen_vitest_config,
  gen_vitest_setup,
  gen_smoke_test,
} from "../../generators/init_react/gen_vitest_configs";
import { gen_lorem_utils } from "../../generators/init_react/gen_lorem_utils";
import { gen_ui_utils } from "../../generators/init_react/gen_ui_utils";
import { gen_asset_stream_lib } from "../../generators/init_react/gen_asset_stream_lib";
import { gen_request_lib } from "../../generators/init_react/gen_request_lib";
import { gen_socket_context } from "../../generators/init_react/gen_socket_context";
import { gen_store } from "../../generators/init_react/gen_store";
import { inject_package_scripts } from "../../injectors/init_react/inject_package_scripts";
import { inject_react_deps } from "../../injectors/init_react/inject_react_deps";
import { inject_redux_provider } from "../../injectors/init_react/inject_redux_provider";
import { inject_socket_provider } from "../../injectors/init_react/inject_socket_provider";
import { AppData } from "../../readers/get_app_data";

const shared_ui_tasks = async (appdata: AppData, uiName: string) => [
  gen_store(appdata, uiName),
  await inject_redux_provider(appdata, uiName),
  inject_socket_provider(appdata, uiName),
  gen_lorem_utils(appdata),
  gen_ui_utils(appdata),
  gen_request_lib(appdata),
  gen_asset_stream_lib(appdata),
  inject_package_scripts(appdata, uiName),
  inject_react_deps(appdata, uiName),
  gen_vitest_config(appdata, uiName),
  gen_vitest_setup(appdata, uiName),
  gen_smoke_test(appdata, uiName),
  gen_socket_context(appdata),
  gen_index_html(appdata, uiName),
  gen_demo_component_styles(appdata),
  gen_demo_pager(appdata),
  gen_theme(appdata),
];

export { shared_ui_tasks };
