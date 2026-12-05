/**
 * Adds the imm_release_manager components and imm_dep_manager packages declarations to config/config.exs, and adds components to that list.
 *
 * @module injectors/release/inject_components_config
 * @example
 * ```ts
 * import { inject_components_config, inject_component_to_config } from "@/injectors/release/inject_components_config";
 * await inject_components_config(appData);
 * await inject_component_to_config(appData, { name: "api", app: "my_app_api" });
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

const COMPONENTS = "config :imm_release_manager";
const PACKAGES = "config :imm_dep_manager";

const declarations = (app: string) => `
# Components: run together with \`mix phx.server\`, or released alone with \`mix release <name>\`
${COMPONENTS}, components: [web: :${app}_web, ui: :${app}_ui]

# Every app's packages. imm_dep_manager declares all of them for development and the full
# server; a component's release build declares only the ones its code reaches.
${PACKAGES},
  packages: [
  ]
`;

const withDeclarations = (app: string) => (content: string) =>
  content.includes(COMPONENTS)
    ? content
    : content.replace(/import Config\n/, `import Config\n${declarations(app)}`);

const inject_components_config = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withDeclarations(AppNameSnake)]];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections },
    "inject_components_config",
  );
};

// How far each bracket moves the depth
const BRACKET_STEP: Record<string, number> = { "[": 1, "]": -1 };

// The index of the bracket that closes the one at `open`
const closing = (text: string, open: number) =>
  [...text.slice(open)].reduce<{ depth: number; at: number }>(
    (acc, char, i) => {
      if (acc.at >= 0) return acc;
      const depth = acc.depth + (BRACKET_STEP[char] ?? 0);
      return { depth, at: depth === 0 ? open + i : -1 };
    },
    { depth: 0, at: -1 },
  ).at;

// Adds `name: value` to the components list starting at `at`, unless it is already there
const appendComponent = (
  content: string,
  at: number,
  { name, app, value }: { name: string; app: string; value: string },
) => {
  const open = content.indexOf("[", at),
    close = closing(content, open),
    list = content.slice(open + 1, close),
    separator = list.trim() ? ", " : "";
  if (
    new RegExp(`(^|[\\s,\\[])${name}:\\s`).test(list) ||
    list.includes(`:${app},`) ||
    list.includes(`:${app}]`) ||
    new RegExp(`:${app}\\s*$`).test(list)
  )
    return content;
  return `${content.slice(0, close).trimEnd()}${separator}${name}: ${value}${content.slice(close)}`;
};

// add_api / add_auth: `components: [web: :app_web]` becomes `components: [web: :app_web, api: :app_api]`;
// add_db passes `value`: `auth_db: {:app_auth_db, db: []}`. Entries may hold lists, so the list end is matched.
const withComponent =
  (name: string, app: string, value: string = `:${app}`) =>
  (content: string) => {
    const at = content.indexOf("components:", content.indexOf(COMPONENTS));
    if (content.indexOf(COMPONENTS) < 0 || at < 0) return content;
    return appendComponent(content, at, { name, app, value });
  };

const inject_component_to_config = (
  { UmbrellaDir }: AppData,
  { name, app, value }: { name: string; app: string; value?: string },
) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withComponent(name, app, value)]];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections },
    "inject_component_to_config",
  );
};

export { inject_component_to_config, inject_components_config, PACKAGES, closing };
