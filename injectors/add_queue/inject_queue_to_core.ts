import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

const DEP = `{:imm_queue, github: "Macioa/imm_queue"}`;

// imm_queue joins the core app's packages in config :imm_dep_manager, where init moved them
const withPackage = (app: string) => (content: string) =>
  content.includes(":imm_queue,") ? content : content.replace(new RegExp(`(\\n(\\s*)${app}: \\[\\n)`), `$1$2  ${DEP},\n`);

// ImmQueue starts after the repo; ImmQueue.children/1 keeps only what a queue runner needs
const withChildren = (content: string) =>
  content.includes("ImmQueue.children")
    ? content
    : content
        .replace(/children = \[\n/, "children = ImmQueue.children([\n")
        .replace(/(\n(\s*)\w+(\.\w+)*\.Repo,\n)/, "$1$2ImmQueue,\n")
        .replace(/\n(\s*)\](\s*\n\s*Supervisor\.start_link\(children)/, "\n$1])$2");

const inject_queue_to_core = ({ LibDir, UmbrellaDir, AppNameSnake }: AppData) =>
  Promise.all([
    inject_file(
      { file: join(UmbrellaDir || "", "config/config.exs"), injections: [[T.REPLACE, /[\s\S]*/, withPackage(AppNameSnake)]] as Injection[] },
      "inject_queue_package"
    ),
    inject_file(
      {
        file: join(LibDir || "", `lib/${AppNameSnake}/application.ex`),
        injections: [[T.REPLACE, /[\s\S]*/, withChildren]] as Injection[],
      },
      "inject_queue_to_application"
    ),
  ]);

export { inject_queue_to_core };
