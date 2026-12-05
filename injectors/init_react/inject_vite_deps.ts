/**
 * Adds Vite to the devDependencies of a UI's package.json.
 *
 * @module injectors/init_react/inject_vite_deps
 * @example
 * ```ts
 * import { inject_vite_deps } from "@/injectors/init_react/inject_vite_deps";
 * await inject_vite_deps(uiDir);
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";

const inject_vite_deps = async (UiDir: string) => {
  const file = path.join(UiDir, "package.json"),
    injections: Injection[] = [
      [InjectType.AFTER, /\"devDependencies\":\s+\{/, `\n    "vite": "^8.3.8",`],
    ];

  return inject_file({ file, injections }, "inject_vite_deps");
};

export { inject_vite_deps };
