/**
 * Writes the bundled logo, animation and icon assets (inlined by esbuild's binary loader) into a UI app's folders.
 *
 * @module assets/index
 * @example
 * ```ts
 * import { write_assets } from "@/assets";
 * await write_assets(appData, "ui");
 * ```
 */
import fs from "fs";
import path from "path";
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import logo from "./logo3.webp";
import evolution from "./evolution.riv.br";
import favicon from "./favicon.png";
import touchIcon from "./apple-touch-icon.png";

// Inlined by esbuild's binary loader. Each asset lands in the given UI folder.
const files = [
  { name: "logo3.webp", dir: "src/assets", content: logo },
  { name: "evolution.riv.br", dir: "src/assets", content: evolution },
  { name: "favicon.png", dir: "public", content: favicon },
  { name: "apple-touch-icon.png", dir: "public", content: touchIcon },
];

const write_assets = async ({ AppDir, AppNameSnake }: AppData, uiName: string = "ui") => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`);
  return Promise.all(
    files.map(async ({ name, dir, content }) => {
      const outDir = join(UiDir, dir);
      await fs.promises.mkdir(outDir, { recursive: true });
      await fs.promises.writeFile(join(outDir, name), content);
      return name;
    }),
  );
};

export { write_assets };
