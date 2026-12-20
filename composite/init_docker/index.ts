/**
 * Writes the project's Docker files; sync_docker regenerates them, and the README's app list, for the
 * current components.
 *
 * @module composite/init_docker/index
 * @example
 * ```ts
 * import { init_docker, sync_docker } from "@/composite/init_docker";
 * await init_docker(appData);
 * await sync_docker(appData);
 * ```
 */
import { gen_docker_shared } from "@/generators/init_docker/gen_docker_shared";
import { gen_docker_component } from "@/generators/init_docker/gen_docker_component";
import { gen_docker_compose } from "@/generators/init_docker/gen_dockercompose";
import { gen_docker_compose_cluster } from "@/generators/init_docker/gen_dockercompose_cluster";
import { gen_docker_compose_isolated } from "@/generators/init_docker/gen_dockercompose_isolated";
import { gen_docker_env } from "@/generators/init_docker/gen_dockerenv";
import { gen_docker_ignore } from "@/generators/init_docker/gen_dockerignore";
import { sync_readme } from "@/generators/init_configs/gen_readme";
import { gen_build_envs } from "@/generators/release/gen_build_envs";
import { gen_release_component_task } from "@/generators/init_docker/gen_release_component_task";
import { inject_docker_scripts_package } from "@/injectors/init_docker/inject_docker_scripts_package";
import { get_components } from "@/readers/get_components";
import { servable } from "@/generators/init_docker/docker_names";
import { AppData } from "@/readers/get_app_data";
import { execute } from "@/runners/index";

const init_package_json = async ({ UmbrellaDir }: AppData) =>
  execute({ dir: UmbrellaDir, command: "npm init -y" }, "init_package_json");

/**
 * Every component's dockerfile (new ones only), all three compose files and the README's apps, from
 * the components list.
 * Each generator that adds a component runs it after declaring the component.
 */
const sync_docker = async (appData: AppData) => {
  const components = get_components(appData),
    services = servable(components),
    files = await Promise.all([
      ...components.map((component) => gen_docker_component(appData, component)),
      gen_docker_compose(appData, services),
      gen_docker_compose_cluster(appData, services),
      gen_docker_compose_isolated(appData, services),
      sync_readme(appData),
    ]);
  return files.flat().filter((file): file is string => Boolean(file));
};

/** The shared stages, settings and build/<env> folders, then the compose files (sync_docker) */
const init_docker = async (appData: AppData) => {
  const init = await Promise.all([
      gen_docker_shared(appData),
      gen_docker_env(appData),
      gen_docker_ignore(appData),
      gen_build_envs(appData),
      gen_release_component_task(appData),
      init_package_json(appData),
    ]),
    scripts = await inject_docker_scripts_package(appData),
    composeFromStartForMixlessDevService = await sync_docker(appData);
  return init.flat().concat(scripts as string[], composeFromStartForMixlessDevService);
};

export { init_docker, sync_docker };
