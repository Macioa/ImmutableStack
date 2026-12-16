/**
 * Writes an umbrella library app's mix.exs and files; every app depends on imm_dep_manager.
 *
 * @module generators/add_queue/gen_lib_app
 * @example
 * ```ts
 * import { gen_lib_app } from "@/generators/add_queue/gen_lib_app";
 * gen_lib_app(appData, { app: "my_queue", deps: [], caller: "add_queue" });
 * ```
 */
import { join } from "@/utils/path";
import { immLibDep } from "@/utils/imm_libs";
import { toUpperCamel } from "@/utils/string";
import { generateFile } from "..";
import { AppData } from "@/readers/get_app_data";

/** A plain umbrella app (no Application, no endpoint): a queue or a worker component */
type LibApp = { app: string; deps: string[]; caller: string };

/** Every umbrella app depends on imm_dep_manager: a release of the app gets its packages through it */
const DEP_MANAGER = immLibDep("imm_dep_manager");

const mixExs = ({ app, deps }: LibApp) => `defmodule ${toUpperCamel(app)}.MixProject do
  use Mix.Project

  def project do
    [
      app: :${app},
      version: "0.1.0",
      build_path: "../../_build",
      config_path: "../../config/config.exs",
      deps_path: "../../deps",
      lockfile: "../../mix.lock",
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      deps: deps()
    ]
  end

  def application, do: [extra_applications: [:logger]]

  defp deps, do: [${[...deps.map((dep) => `{:${dep}, in_umbrella: true}`), DEP_MANAGER].join(", ")}]
end
`;

const FORMATTER = `[
  inputs: ["*.{ex,exs}", "{config,lib,test}/**/*.{ex,exs}"]
]
`;

const gen_lib_app = ({ AppDir }: AppData, libApp: LibApp) => {
  const dir = join(AppDir || "", libApp.app);
  return Promise.all([
    generateFile({ filename: "mix.exs", dir, content: mixExs(libApp) }, libApp.caller),
    generateFile({ filename: ".formatter.exs", dir, content: FORMATTER }, libApp.caller),
    generateFile(
      { filename: "test_helper.exs", dir: join(dir, "test"), content: "ExUnit.start()\n" },
      libApp.caller,
    ),
  ]);
};

export { gen_lib_app };
export type { LibApp };
