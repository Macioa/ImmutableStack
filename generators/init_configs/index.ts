/**
 * Entry point for the init config generators: gen_all_configs writes the gitignores, cursorrules, readmes, agent rules, tool versions and env configs together.
 *
 * @module generators/init_configs/index
 * @example
 * ```ts
 * import { gen_all_configs } from "@/generators/init_configs";
 * await gen_all_configs(appData, "ui");
 * ```
 */
import { gen_agents_md } from "./gen_agents_md";
import { gen_cursorrules } from "./gen_cursorrules";
import { gen_cursorrules_phoenix } from "./gen_cursorrules_phoenix";
import { gen_cursorrules_react } from "./gen_cursorrules_react";
import { gen_gitignore } from "./gen_gitignore";
import { gen_gitignore_phoenix } from "./gen_gitignore_phoenix";
import { gen_gitignore_react } from "./gen_gitignore_react";
import { gen_line_endings } from "./gen_line_endings";
import { gen_readme } from "./gen_readme";
import { gen_readme_phoenix } from "./gen_readme_phoenix";
import { gen_readme_react } from "./gen_readme_react";
import { gen_tool_versions } from "./gen_tool_versions";
import { gen_dev_config_env } from "./gen_devcfgenv";
import { gen_docker_config_env } from "./gen_dockercfgenv";

const gen_all_configs = async (appdata: any, uiName: string = "ui") =>
  Promise.all([
    gen_gitignore(appdata),
    gen_gitignore_phoenix(appdata),
    gen_gitignore_react(appdata, uiName),
    gen_line_endings(appdata),
    gen_agents_md(appdata),
    gen_cursorrules(appdata),
    gen_cursorrules_phoenix(appdata),
    gen_cursorrules_react(appdata, uiName),
    gen_readme(appdata),
    gen_readme_phoenix(appdata),
    gen_readme_react(appdata, uiName),
    gen_tool_versions(appdata),
  ]);

export {
  gen_all_configs,
  gen_agents_md,
  gen_cursorrules,
  gen_cursorrules_phoenix,
  gen_cursorrules_react,
  gen_gitignore,
  gen_gitignore_phoenix,
  gen_gitignore_react,
  gen_line_endings,
  gen_readme,
  gen_readme_phoenix,
  gen_readme_react,
  gen_tool_versions,
  gen_dev_config_env,
  gen_docker_config_env,
};
