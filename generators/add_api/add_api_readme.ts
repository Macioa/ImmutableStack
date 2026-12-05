/**
 * Writes the API app's README.
 *
 * @module generators/add_api/add_api_readme
 * @example
 * ```ts
 * import { add_api_readme } from "@/generators/add_api/add_api_readme";
 * add_api_readme(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";

const add_api_readme = async ({ AppDir, AppNameSnake, ApiNameSnake, ApiNameCamel }: ApiAppData) => {
  const filename = "README.md",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}`),
    content = `# ${ApiNameCamel}

API Web Application.

This is a Phoenix web application that provides an additional API endpoint.
`;

  return generateFile({ filename, dir, content }, "add_api_readme");
};

export { add_api_readme };
