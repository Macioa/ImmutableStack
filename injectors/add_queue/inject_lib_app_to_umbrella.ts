/**
 * Adds a new lib app to the umbrella mix.exs apps list and the queue data folder to .gitignore.
 *
 * @module injectors/add_queue/inject_lib_app_to_umbrella
 * @example
 * ```ts
 * import { inject_lib_app_to_umbrella, inject_queue_gitignore } from "@/injectors/add_queue/inject_lib_app_to_umbrella";
 * inject_lib_app_to_umbrella(appData, { app: "imm_queue" });
 * inject_queue_gitignore(appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { rewrite_file } from "../shared/whole_file";

/** Unanchored: `mix test` in one app writes its own .imm_queue/ */
const IGNORE = ".imm_queue/";

/** `apps: [:app, :app_web]` in the root mix.exs gets the new umbrella app */
const withApp = (app: string) => (content: string) =>
  content.includes(`:${app}]`) || content.includes(`:${app},`)
    ? content
    : content.replace(/apps:\s*\[([^\]]*)\]/, (_m, apps) => `apps: [${apps.trim()}, :${app}]`);

const inject_lib_app_to_umbrella = ({ UmbrellaDir }: AppData, { app }: { app: string }) =>
  rewrite_file(join(UmbrellaDir || "", "mix.exs"), withApp(app), "inject_lib_app_to_umbrella");

/** imm_queue keeps config snapshots, one per node (change checks) */
const withIgnore = (content: string) =>
  content.includes(IGNORE)
    ? content
    : `${content.trimEnd()}\n\n# imm_queue config snapshots, one per node (change checks)\n${IGNORE}\n`;

const inject_queue_gitignore = ({ UmbrellaDir }: AppData) =>
  rewrite_file(join(UmbrellaDir || "", ".gitignore"), withIgnore, "inject_queue_gitignore");

export { inject_lib_app_to_umbrella, inject_queue_gitignore };
