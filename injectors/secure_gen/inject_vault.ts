/**
 * Wires the vault into a project: the kind's routes in its target API router, the /vault_api scope in
 * the main web router, the TokenStore in the core app's supervision tree, and the vault keys
 * (random per project in dev and test, VAULT_* env in prod) with the vault origin allowed by CORS.
 *
 * @module injectors/secure_gen/inject_vault
 * @example
 * ```ts
 * import { inject_vault } from "@/injectors/secure_gen/inject_vault";
 * await inject_vault(secureGenerator);
 * ```
 */
import { randomBytes } from "crypto";
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, InjectType, Injection } from "@/injectors/index";
import type { SecureGenerator } from "@/readers/secure_genfile";
import { webLibDir, webModule } from "@/generators/secure_gen/gen_vault_controllers";

const VAULT_DEV_ORIGIN = "http://localhost:4100";

const key = () => randomBytes(32).toString("base64url");

const API_SCOPE = /^  scope "\/api", [\w.]+ do\n\s*pipe_through[\s(]{1,3}:api\)?(?=\s*\n)/m;

const kindPath = ({ name }: SecureGenerator) => `/${name.singleSnake}_vault`;

// list / create / delete / mint_token for the kind, in its API's authenticated /api scope
const inject_kind_routes = (generator: SecureGenerator) => {
  const { target, generate } = generator,
    controller = generate.http_controller,
    path = kindPath(generator),
    file = join(target.WebDir, "lib", target.WebLib, "router.ex"),
    routes =
      `\nget "${path}", ${controller}, :index` +
      `\npost "${path}", ${controller}, :create` +
      `\ndelete "${path}/:id", ${controller}, :delete` +
      `\npost "${path}/:id/vault_token", ${controller}, :mint_token`,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        API_SCOPE,
        (content: string) =>
          content.includes(`"${path}", ${controller}`)
            ? content
            : content.replace(API_SCOPE, (match) => `${match}${routes}`),
      ],
    ];
  return inject_file({ file, injections }, "inject_vault_kind_routes");
};

// The vault iframe's API: no user auth (it carries a vault token), JSON only
const inject_vault_scope = (generator: SecureGenerator) => {
  const file = join(webLibDir(generator), "router.ex"),
    scope = `  pipeline :vault_api do
    plug(:accepts, ["json"])
  end

  # The vault iframe (its own origin) spends single-use vault tokens here
  scope "/vault_api", ${webModule(generator)} do
    pipe_through(:vault_api)
    post("/reveal", VaultIoController, :reveal)
    post("/write", VaultIoController, :write)
  end

`,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /^  pipeline :api do/m,
        (content: string) =>
          content.includes("VaultIoController")
            ? content
            : content.replace(/^  pipeline :api do/m, `${scope}  pipeline :api do`),
      ],
    ];
  return inject_file({ file, injections }, "inject_vault_scope");
};

const inject_token_store = ({ AppData }: SecureGenerator) => {
  const { LibDir, AppNameSnake, AppNameCamel } = AppData,
    file = join(LibDir, "lib", AppNameSnake, "application.ex"),
    child = `${AppNameCamel}.Vault.TokenStore`,
    children = /children = \[\n/,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        children,
        (content: string) =>
          content.includes(child)
            ? content
            : content.replace(children, (m) => `${m}      ${child},\n`),
      ],
    ];
  return inject_file({ file, injections }, "inject_vault_token_store");
};

const devKeys = ({ AppNameSnake, AppNameCamel }: SecureGenerator["AppData"], env: string) => `
# ** VAULT ** keys for ${env} only, random per project. Prod reads VAULT_* in runtime.exs.
config :${AppNameSnake}, ${AppNameCamel}.Vault,
  token_seed: "${key()}",
  encryption_key: "${key()}",
  origin: "${VAULT_DEV_ORIGIN}"
`;

const runtimeVault = ({ AppNameSnake, AppNameCamel }: SecureGenerator["AppData"]) => `
# ** VAULT ** secure_gen keys and the vault origin (its own subdomain, e.g. https://vault.example.com)
if config_env() == :prod do
  config :${AppNameSnake}, ${AppNameCamel}.Vault,
    token_seed: System.fetch_env!("VAULT_TOKEN_SEED"),
    encryption_key: System.fetch_env!("VAULT_ENCRYPTION_KEY"),
    origin: System.fetch_env!("VAULT_ORIGIN")

  config :${AppNameSnake}, CORSPlug,
    origin:
      Enum.uniq([
        System.fetch_env!("VAULT_ORIGIN") | List.wrap(Application.get_env(:${AppNameSnake}, CORSPlug)[:origin])
      ])
end
`;

const appendOnce = (file: string, text: string, caller: string) =>
  existsSync(file)
    ? inject_file(
        {
          file,
          injections: [
            [
              InjectType.REPLACE,
              /[\s\S]*/,
              (c: string) => (c.includes("# ** VAULT **") ? c : `${c.trimEnd()}\n${text}`),
            ],
          ],
        },
        caller,
      )
    : [];

const inject_vault_config = ({ AppData }: SecureGenerator) => {
  const { UmbrellaDir } = AppData,
    config = join(UmbrellaDir, "config");
  return Promise.all([
    appendOnce(join(config, "dev", "config.exs"), devKeys(AppData, "dev"), "inject_vault_config"),
    appendOnce(join(config, "test", "config.exs"), devKeys(AppData, "test"), "inject_vault_config"),
    appendOnce(join(config, "runtime.exs"), runtimeVault(AppData), "inject_vault_config"),
  ]);
};

// Sequential where two touch one router (the kind's API may be the main web app)
const inject_vault = async (generator: SecureGenerator) => [
  await inject_kind_routes(generator),
  await inject_vault_scope(generator),
  await inject_token_store(generator),
  await inject_vault_config(generator),
];

export { inject_vault, VAULT_DEV_ORIGIN, kindPath };
