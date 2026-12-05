import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { join } from "@/utils/path";
import { buildDir } from "@/generators/init_docker/docker_names";

const BUILD_ENVS = ["dev", "staging", "prod"];

// docker/build/<env>: git tracked, so each folder keeps a .gitkeep until a release lands in it
const gen_build_envs = (appData: AppData) =>
  Promise.all(
    BUILD_ENVS.map((env) =>
      generateFileOnce(
        { dir: join(buildDir(appData), env), filename: ".gitkeep", content: "" },
        "gen_build_envs",
      ),
    ),
  ).then((files) => files.flat());

export { gen_build_envs, BUILD_ENVS };
