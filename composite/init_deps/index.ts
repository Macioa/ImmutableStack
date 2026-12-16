/**
 * Init Deps: installs Phoenix and React dependencies in parallel.
 *
 * With offline, hex resolves from its local registry cache first, then falls back online.
 *
 * @module composite/init_deps/index
 * @example
 * ```ts
 * import { install_all_deps } from "@/composite/init_deps";
 * await install_all_deps(appData, { offline: true });
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { mix_deps_get, pnpm_install } from "@/runners/install";
import { log } from "../../utils/logger";

/** The deps.get alias also installs UI deps, which run separately here */
const mixDepsGet = ({ UmbrellaDir }: AppData, offline: boolean) =>
  mix_deps_get(UmbrellaDir, "init_deps", {
    skipUi: true,
    env: offline ? { ...process.env, HEX_OFFLINE: "1" } : process.env,
  });

const install_mix_deps = async (
  appData: AppData,
  { offline = false }: { offline?: boolean } = {},
) =>
  offline
    ? mixDepsGet(appData, true).catch(() => mixDepsGet(appData, false))
    : mixDepsGet(appData, false);

const install_ui_deps = async ({ AppDir }: AppData) => pnpm_install(AppDir, "init_deps");

const install_all_deps = async (
  appData: AppData,
  { offline = false }: { offline?: boolean } = {},
) => {
  log({ level: 1, color: "BLUE" }, `\n\n Retrieving dependencies for React and Phoenix...\n\n`);
  return Promise.all([install_mix_deps(appData, { offline }), install_ui_deps(appData)]);
};

export { install_all_deps, install_mix_deps, install_ui_deps };
