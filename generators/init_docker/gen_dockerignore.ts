/**
 * Writes the umbrella project's .dockerignore.
 *
 * @module generators/init_docker/gen_dockerignore
 * @example
 * ```ts
 * import { gen_docker_ignore } from "@/generators/init_docker/gen_dockerignore";
 * await gen_docker_ignore(appData);
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { generateFile } from "../index";

const gen_docker_ignore = async ({ UmbrellaDir }: AppData) => {
  let dir = UmbrellaDir || "";
  const filename = ".dockerignore",
    content = `_build
deps
node_modules
**/node_modules
**/_build
docker`;

  return generateFile({ filename, dir, content }, "gen_docker_ignore");
};

export { gen_docker_ignore };
