/**
 * Writes the README.md for a React UI app.
 *
 * @module generators/init_configs/gen_readme_react
 * @example
 * ```ts
 * import { gen_readme_react } from "@/generators/init_configs/gen_readme_react";
 * await gen_readme_react(appData, "ui");
 * ```
 */
import path from "path";
import { AppData } from "../../readers/get_app_data";
import { generateFile } from "../index";

const gen_readme_react = async (
  { AppNameSnake, AppDir, AppNameCamel }: AppData,
  uiName: string = "ui",
) => {
  const dir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    filename = "README.md",
    content = `# ${AppNameCamel} UI

React/TypeScript frontend with Vite.

## Development

\`\`\`bash
pnpm install
pnpm run dev
\`\`\`

## Testing

\`\`\`bash
pnpm test
\`\`\`

## Building

\`\`\`bash
pnpm run build
pnpm run preview
\`\`\`

## Parent Repository

Part of [${AppNameCamel}.Umbrella](../..)

*Note: These commands can also be managed through mix commands in the parent umbrella app.*

---

*Generated with [ImmutableStack](https://www.immutablestack.com)*`;

  return generateFile({ filename, dir, content }, "gen_readme_react");
};

export { gen_readme_react };
