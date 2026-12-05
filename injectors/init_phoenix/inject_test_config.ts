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
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "../../readers/get_app_data";
import { db } from "../../utils/database";

// A database's test host comes from DATABASE_HOST (or <NAME>_DATABASE_HOST) through config/runtime.exs,
// so the test config keeps plain localhost defaults
const inject_test_config = async ({ UmbrellaDir, Database }: AppData) => {
  const file = envConfigFile(UmbrellaDir, "test"),
    injections: Injection[] = [
      [InjectType.REPLACE, /[\s\S]*/, (content: string) => db(Database).localize(content)],
    ];
  return inject_file({ file, injections }, "inject_test_config");
};

export { inject_test_config };
