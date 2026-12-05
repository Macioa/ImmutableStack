import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

// Unanchored: `mix test` in one app writes its own .imm_queue/
const IGNORE = ".imm_queue/";

// `apps: [:app, :app_web]` in the root mix.exs gets the new umbrella app
const withApp = (app: string) => (content: string) =>
  content.includes(`:${app}]`) || content.includes(`:${app},`)
    ? content
    : content.replace(/apps:\s*\[([^\]]*)\]/, (_m, apps) => `apps: [${apps.trim()}, :${app}]`);

const inject_lib_app_to_umbrella = ({ UmbrellaDir }: AppData, { app }: { app: string }) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withApp(app)]];
  return inject_file(
    { file: join(UmbrellaDir || "", "mix.exs"), injections },
    "inject_lib_app_to_umbrella",
  );
};

// imm_queue keeps config snapshots, one per node (change checks)
const withIgnore = (content: string) =>
  content.includes(IGNORE)
    ? content
    : `${content.trimEnd()}\n\n# imm_queue config snapshots, one per node (change checks)\n${IGNORE}\n`;

const inject_queue_gitignore = ({ UmbrellaDir }: AppData) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withIgnore]];
  return inject_file(
    { file: join(UmbrellaDir || "", ".gitignore"), injections },
    "inject_queue_gitignore",
  );
};

export { inject_lib_app_to_umbrella, inject_queue_gitignore };
