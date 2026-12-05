/**
 * Writes the UI .env file with the web API URL and related settings.
 *
 * @module generators/init_react/gen_react_config
 * @example
 * ```ts
 * import { gen_react_config } from "@/generators/init_react/gen_react_config";
 * gen_react_config("my_app", uiDir);
 * ```
 */
import { generateFile } from "../index";

const gen_react_config = async (AppName: string, UiDir: string) => {
  const content = `
${AppName.toUpperCase()}_WEB_API_URL=http://localhost:4000/api
${AppName.toUpperCase()}_FEATURE_FLAG_EXAMPLE=true

# ENV setting can be programmatically detected with process.env.NODE_ENV
# ENV setting can be forced with command line: NODE_ENV=staging pnpm run build

# ENV variables can be accessed with process.env.VAR_NAME
#           Ex: process.env.${AppName.toUpperCase()}_WEB_API_URL
#           Value: "http://localhost:4000/api"

# Copy to .env.production for production settings or .env.test for test settings
`;

  return generateFile({ dir: UiDir, filename: ".env.development", content }, "gen_react_config");
};

export { gen_react_config };
