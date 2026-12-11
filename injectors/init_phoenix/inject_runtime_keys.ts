/**
 * Adds the secrets lookup to the top of config/runtime.exs: key, keys and connection_env read <App>.Secrets, where every secret was compiled in at build time.
 *
 * @module injectors/init_phoenix/inject_runtime_keys
 * @example
 * ```ts
 * import { inject_runtime_keys } from "@/injectors/init_phoenix/inject_runtime_keys";
 * await inject_runtime_keys(appData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";

const MARKER = "# Secrets (external service keys";

/** No secret is read at start: runtime.exs only hands the compiled values to each feature */
const resolver = (_app: string, camel: string) => `
${MARKER}, connection settings, SECRET_KEY_BASE) are compiled into
# ${camel}.Secrets at build time: none is read from this file, env vars or config at start.
key = &${camel}.Secrets.key/3
keys = &${camel}.Secrets.keys/1
connection_env = ${camel}.Secrets.connection_env()

# Features (add_auth: oauth, email) read their keys below this line, databases their connections
_ = {key, keys, connection_env}
`;

const keysFirst = (app: string, camel: string) => (content: string) =>
  content.includes(MARKER)
    ? content
    : content.replace(/import Config\n/, `import Config\n${resolver(app, camel)}`);

const inject_runtime_keys = ({ UmbrellaDir, AppNameSnake, AppNameCamel }: AppData) => {
  const injections: Injection[] = [
    [
      InjectType.REPLACE,
      /[\s\S]*/,
      (content: string) => keysFirst(AppNameSnake, AppNameCamel)(content),
    ],
  ];
  return inject_file(
    { file: join(UmbrellaDir, "config", "runtime.exs"), injections },
    "inject_runtime_keys",
  );
};

export { inject_runtime_keys };
