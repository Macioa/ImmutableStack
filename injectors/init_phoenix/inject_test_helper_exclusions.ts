/**
 * Makes every umbrella app's test_helper.exs exclude :cluster tests from ExUnit.
 *
 * @module injectors/init_phoenix/inject_test_helper_exclusions
 * @example
 * ```ts
 * import { inject_test_helper_exclusions } from "@/injectors/init_phoenix/inject_test_helper_exclusions";
 * await inject_test_helper_exclusions(appData);
 * ```
 */
import fs from "fs";
import path from "path";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "../../readers/get_app_data";

const inject_test_helper_exclusions = async ({ UmbrellaDir }: AppData) => {
  const appsDir = path.join(UmbrellaDir, "apps"),
    elixirApps = fs
      .readdirSync(appsDir, { withFileTypes: true })
      .filter((dirent) => dirent.isDirectory())
      .map((dirent) => dirent.name)
      .filter((appName) => {
        const mixExsPath = path.join(appsDir, appName, "mix.exs");
        return fs.existsSync(mixExsPath);
      }),
    injections: Injection[] = [
      [InjectType.REPLACE, /ExUnit\.start\(\)/, `ExUnit.start(exclude: [:cluster, :db])`],
    ],
    injectedHelpers = await Promise.all(
      elixirApps.map(async (appName) => {
        const testHelperPath = path.join(appsDir, appName, "test", "test_helper.exs"),
          hasTestHelper = fs.existsSync(testHelperPath);

        if (hasTestHelper) {
          return await inject_file(
            { file: testHelperPath, injections },
            `inject_test_helper_exclusions_${appName}`,
          );
        }
        return null;
      }),
    );

  return injectedHelpers.filter((result) => result !== null).flat();
};

export { inject_test_helper_exclusions };
