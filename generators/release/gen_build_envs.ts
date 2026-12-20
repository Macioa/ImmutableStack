/**
 * Writes the dev, staging and prod build env folders once, never overwriting them.
 *
 * The folders are git tracked, so each keeps a .gitkeep until a release lands in it.
 *
 * @module generators/release/gen_build_envs
 * @example
 * ```ts
 * import { gen_build_envs } from "@/generators/release/gen_build_envs";
 * gen_build_envs(appData);
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { join } from "@/utils/path";

const BUILD_ENVS = ["dev", "staging", "prod"];

const gen_build_envs = (appData: AppData) =>
  Promise.all(
    BUILD_ENVS.map((env) =>
      generateFileOnce(
        { dir: join(appData.BuildDir, env), filename: ".gitkeep", content: "" },
        "gen_build_envs",
      ),
    ),
  ).then((files) => files.flat());

export { gen_build_envs, BUILD_ENVS };
