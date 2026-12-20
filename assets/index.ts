/**
 * Writes the bundled logo, animation and icon assets (inlined by esbuild's binary loader): the logo
 * and animation once to lib/typescript/components, shared by every UI; the icons to the UI's public/.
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

type Asset = { name: string; dir: string; content: Uint8Array; shared: boolean };

/**
 * Inlined by esbuild's binary loader. Shared assets land in lib/typescript, the rest in the UI folder.
 */
const files: Asset[] = [
  { name: "logo3.webp", dir: "components/assets", content: logo, shared: true },
  {
    name: "evolution.riv.br",
    dir: "components/evolution/assets",
    content: evolution,
    shared: true,
  },
  { name: "favicon.png", dir: "public", content: favicon, shared: false },
  { name: "apple-touch-icon.png", dir: "public", content: touchIcon, shared: false },
];

/** A shared asset already in lib/typescript is kept */
const writeAsset = async ({ name, dir, content, shared }: Asset, root: string) => {
  const outDir = join(root, dir),
    file = join(outDir, name);
  if (shared && fs.existsSync(file)) return name;
  await fs.promises.mkdir(outDir, { recursive: true });
  await fs.promises.writeFile(file, content);
  return name;
};

const write_assets = async (
  { AppDir, AppNameSnake, TypescriptDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`);
  return Promise.all(files.map((asset) => writeAsset(asset, asset.shared ? TypescriptDir : UiDir)));
};

export { write_assets };
