/**
 * Writes the lib app's .formatter.exs, which skips lib/typescript so mix format never walks its node_modules link.
 *
 * @module generators/init_phoenix/gen_lib_formatter
 * @example
 * ```ts
 * import { gen_lib_formatter } from "@/generators/init_phoenix/gen_lib_formatter";
 * await gen_lib_formatter(appData);
 * ```
 */
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

/**
 * phx.new's inputs glob lib/**, which walks lib/typescript/node_modules (a link to every package
 * in apps/node_modules): matching alone took ~45s, and it formatted Elixir shipped inside npm
 * packages. lib/typescript is TypeScript, formatted by oxfmt, so the lib app skips it.
 */
const LIB_FORMATTER = `# lib/typescript is TypeScript (formatted by oxfmt) and links node_modules: never walk it
# Read from __DIR__: mix format evaluates this file from the umbrella root
lib = Path.join(__DIR__, "lib")

lib_dirs =
  lib
  |> File.ls!()
  |> Enum.filter(&File.dir?(Path.join(lib, &1)))
  |> Enum.reject(&(&1 == "typescript"))

[
  inputs:
    ["*.{ex,exs}", "{config,test}/**/*.{ex,exs}", "lib/*.{ex,exs}"] ++
      Enum.map(lib_dirs, &"lib/#{&1}/**/*.{ex,exs}")
]
`;

const gen_lib_formatter = async ({ LibDir }: AppData) =>
  generateFile(
    { dir: LibDir, filename: ".formatter.exs", content: LIB_FORMATTER },
    "gen_lib_formatter",
  );

export { gen_lib_formatter };
