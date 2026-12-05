/**
 * Adds imm_queue to the core app's packages and its supervision children.
 *
 * @module injectors/add_queue/inject_queue_to_core
 * @example
 * ```ts
 * import { inject_queue_to_core } from "@/injectors/add_queue/inject_queue_to_core";
 * inject_queue_to_core(appData);
 * ```
 */
import { join } from "@/utils/path";
import { immLibDep } from "@/utils/imm_libs";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

const DEP = immLibDep("imm_queue");

// imm_queue joins the core app's packages in config :imm_dep_manager, where init moved them
const withPackage = (app: string) => (content: string) =>
  content.includes(":imm_queue,")
    ? content
    : content.replace(new RegExp(`(\\n(\\s*)${app}: \\[\\n)`), `$1$2  ${DEP},\n`);

// ImmQueue starts after the repo; ImmQueue.children/1 keeps only what a queue runner needs.
// Once the repo is its own app (add_db) it starts before the core app, so ImmQueue goes first.
const REPO_CHILD = /(\n(\s*)\w+(\.\w+)*\.Repo,\n)/;

const withQueueChild = (content: string) =>
  REPO_CHILD.test(content)
    ? content
        .replace(/children = \[\n/, "children = ImmQueue.children([\n")
        .replace(REPO_CHILD, "$1$2ImmQueue,\n")
    : content.replace(/children = \[\n(\s*)/, "children = ImmQueue.children([\n$1ImmQueue,\n$1");

const withChildren = (content: string) =>
  content.includes("ImmQueue.children")
    ? content
    : withQueueChild(content).replace(
        /\n(\s*)\](\s*\n\s*Supervisor\.start_link\(children)/,
        "\n$1])$2",
      );

const inject_queue_to_core = ({ LibDir, UmbrellaDir, AppNameSnake }: AppData) =>
  Promise.all([
    inject_file(
      {
        file: join(UmbrellaDir || "", "config/config.exs"),
        injections: [[T.REPLACE, /[\s\S]*/, withPackage(AppNameSnake)]] as Injection[],
      },
      "inject_queue_package",
    ),
    inject_file(
      {
        file: join(LibDir || "", `lib/${AppNameSnake}/application.ex`),
        injections: [[T.REPLACE, /[\s\S]*/, withChildren]] as Injection[],
      },
      "inject_queue_to_application",
    ),
  ]);

export { inject_queue_to_core };
