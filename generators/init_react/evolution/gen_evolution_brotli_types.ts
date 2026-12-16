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
import { join } from "@/utils/path";
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Types for ?brotli imports */
const gen_evolution_brotli_types = async ({ TypescriptDir }: AppData, _uiName: string = "ui") => {
  const filename = "brotli.d.ts",
    dir = join(TypescriptDir, "components/evolution"),
    content = `declare module "*?brotli" {
  const url: string;
  export default url;
}
`;
  return generateFileOnce({ filename, dir, content }, "gen_evolution_brotli_types");
};

export { gen_evolution_brotli_types };
