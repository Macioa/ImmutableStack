import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

const MARKER = "config :imm_release_manager";

const declarations = (app: string) => `
# Components: run together with \`mix phx.server\`, or released alone with \`mix release <name>\`
${MARKER}, components: [web: :${app}_web]

# Queues, pub-subs and logstreams: https://github.com/Macioa/imm_queue
config :imm_queue, queues_and_streams: []
`;

const withDeclarations = (app: string) => (content: string) =>
  content.includes(MARKER) ? content : content.replace(/import Config\n/, `import Config\n${declarations(app)}`);

const inject_components_config = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withDeclarations(AppNameSnake)]];
  return inject_file({ file: join(UmbrellaDir || "", "config/config.exs"), injections }, "inject_components_config");
};

// add_api / add_auth: `components: [web: :app_web]` becomes `components: [web: :app_web, api: :app_api]`
const withComponent = (name: string, app: string) => (content: string) =>
  content.includes(`${name}: :${app}`)
    ? content
    : content.replace(new RegExp(`(${MARKER},\\s*components:\\s*\\[[^\\]]*?)\\s*\\]`), `$1, ${name}: :${app}]`);

const inject_component_to_config = ({ UmbrellaDir }: AppData, { name, app }: { name: string; app: string }) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withComponent(name, app)]];
  return inject_file({ file: join(UmbrellaDir || "", "config/config.exs"), injections }, "inject_component_to_config");
};

export { inject_component_to_config, inject_components_config };
