/**
 * Adds the libcluster dependency to the core app's mix.exs, unless it is already there.
 *
 * @module injectors/init_phoenix/inject_cluster_deps
 * @example
 * ```ts
 * import { inject_cluster_deps } from "@/injectors/init_phoenix/inject_cluster_deps";
 * await inject_cluster_deps(appData);
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";

const inject_cluster_deps = async ({ LibDir }: AppData) => {
  const file = path.join(LibDir, "mix.exs"),
    fs = require("fs"),
    mixExs = fs.readFileSync(file, "utf8"),
    hasLibcluster = mixExs.includes('{:libcluster, "~> 3.0"}'),
    injections: Injection[] = [
      [T.AFTER, /defp\sdeps\sdo\s*\n{0,5}\s*\[/, `\n      {:libcluster, "~> 3.0"},\n`],
    ];

  if (hasLibcluster) {
    console.log("libcluster dependency already exists in mix.exs, skipping injection");
    return Promise.resolve([file]);
  }

  return inject_file({ file, injections }, "inject_cluster_deps");
};

export { inject_cluster_deps };
