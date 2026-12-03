import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

const DEPS = [`{:imm_queue, github: "Macioa/imm_queue"}`, `{:imm_dep_manager, github: "Macioa/imm_dep_manager"}`];

// imm_dep_manager fetches only the packages the configured queues use
const withDeps = (content: string) =>
  content.includes(":imm_queue")
    ? content
    : content.replace(
        /(defp deps do\s*\n\s*\[[\s\S]*?)\n(\s*)\]\n(\s*)end/,
        (_m, body, close, end) => `${body},\n${DEPS.map((dep) => `      ${dep}`).join(",\n")}\n${close}]\n${end}end`
      );

// ImmQueue starts after the repo; ImmQueue.children/1 keeps only what a queue runner needs
const withChildren = (content: string) =>
  content.includes("ImmQueue.children")
    ? content
    : content
        .replace(/children = \[\n/, "children = ImmQueue.children([\n")
        .replace(/(\n(\s*)\w+(\.\w+)*\.Repo,\n)/, "$1$2ImmQueue,\n")
        .replace(/\n(\s*)\](\s*\n\s*Supervisor\.start_link\(children)/, "\n$1])$2");

const inject_queue_to_core = ({ LibDir, AppNameSnake }: AppData) =>
  Promise.all([
    inject_file({ file: join(LibDir || "", "mix.exs"), injections: [[T.REPLACE, /[\s\S]*/, withDeps]] }, "inject_queue_deps"),
    inject_file(
      {
        file: join(LibDir || "", `lib/${AppNameSnake}/application.ex`),
        injections: [[T.REPLACE, /[\s\S]*/, withChildren]] as Injection[],
      },
      "inject_queue_to_application"
    ),
  ]);

export { inject_queue_to_core };
