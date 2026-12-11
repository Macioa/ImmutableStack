/**
 * Writes brotli.d.ts, the TypeScript types for ?brotli asset imports in the evolution animation.
 *
 * @module generators/init_react/evolution/gen_evolution_brotli_types
 * @example
 * ```ts
 * import { gen_evolution_brotli_types } from "@/generators/init_react/evolution/gen_evolution_brotli_types";
 * gen_evolution_brotli_types(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Types for ?brotli imports */
const gen_evolution_brotli_types = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const filename = "brotli.d.ts",
    dir = join(path.join(AppDir, `${AppNameSnake}_${uiName}`), "src/evolution"),
    content = `declare module "*?brotli" {
  const url: string;
  export default url;
}
`;
  return generateFile({ filename, dir, content }, "gen_evolution_brotli_types");
};

export { gen_evolution_brotli_types };
