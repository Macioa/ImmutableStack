/**
 * Names and folders of the API umbrella app (<app>_<api>), shared by the add_api generators so each one does not rebuild them.
 *
 * @module generators/add_api/api_paths
 * @example
 * ```ts
 * import { api_paths } from "@/generators/add_api/api_paths";
 * const { apiAppName, appDir, libDir, testDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake });
 * ```
 */
import { join } from "@/utils/path";

type ApiPathInput = { AppDir?: string; AppNameSnake?: string; ApiNameSnake: string };

/** apiAppName is the OTP app; appDir its root, libDir its lib/<apiAppName> and testDir its test folder */
const api_paths = ({ AppDir, AppNameSnake, ApiNameSnake }: ApiPathInput) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    appDir = join(AppDir || "", apiAppName);
  return {
    apiAppName,
    appDir,
    libDir: join(appDir, "lib", apiAppName),
    testDir: join(appDir, "test"),
  };
};

export { api_paths };
export type { ApiPathInput };
