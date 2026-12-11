/**
 * Rewrites config/test/config.exs with the database's localhost defaults; the test host comes from DATABASE_HOST through config/runtime.exs.
 *
 * @module injectors/init_phoenix/inject_test_config
 * @example
 * ```ts
 * import { inject_test_config } from "@/injectors/init_phoenix/inject_test_config";
 * await inject_test_config(appData);
 * ```
 */
import { envConfigFile } from "@/utils/config_paths";
import { AppData } from "../../readers/get_app_data";
import { db } from "../../utils/database";
import { rewrite_file } from "../shared/whole_file";

/**
 * A database's test host comes from DATABASE_HOST (or <NAME>_DATABASE_HOST) through config/runtime.exs,
 * so the test config keeps plain localhost defaults
 */
const inject_test_config = async ({ UmbrellaDir, Database }: AppData) =>
  rewrite_file(
    envConfigFile(UmbrellaDir, "test"),
    (content) => db(Database).localize(content),
    "inject_test_config",
  );

export { inject_test_config };
