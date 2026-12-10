/**
 * Wires the vault into a project: the kind's routes in its target API router, the /vault_api scope in
 * the main web router, the TokenStore in the core app's supervision tree, and the vault keys
 * (random per project in dev and test, VAULT_* env in prod) with the vault origin allowed by CORS.
 *
 * - Kind routes (list / create / delete / mint_token) go in the kind's API's authenticated /api scope.
 * - /vault_api is the vault iframe's API on its own origin: no user auth (it spends single-use vault
 *   tokens), JSON only.
 * - Step-up routes guard a reveal: signed in, in the main web app's authenticated /api scope.
 * - Router edits for one router.ex (the kind's API may be the main web app) are applied in order in a
 *   single read/write; a separate add_api target gets its own file.
 * - Dev and test configs get random keys; prod reads VAULT_* in runtime.exs, where VAULT_ORIGIN is the
 *   vault's own subdomain (e.g. https://vault.example.com).
 * - `# ** VAULT **` in the appended config is the append_once idempotency marker.
 * - Routers, supervisor and config files are disjoint, so they are written concurrently.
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
import { append_once, inject_file, InjectType, Injection } from "@/injectors/index";
import type { SecureGenerator } from "@/readers/secure_genfile";
import { webLibDir, webModule } from "@/generators/secure_gen/gen_vault_controllers";

const VAULT_DEV_ORIGIN = "http://localhost:4100";

const key = () => randomBytes(32).toString("base64url");

const API_SCOPE = /^  scope "\/api", [\w.]+ do\n\s*pipe_through[\s(]{1,3}:api\)?(?=\s*\n)/m;

const kindPath = ({ name }: SecureGenerator) => `/${name.singleSnake}_vault`;

type FileInjection = { file: string; injection: Injection };

const after_api_scope = (marker: string, routes: string): Injection => [
  InjectType.REPLACE,
  API_SCOPE,
  (content: string) =>
    content.includes(marker) ? content : content.replace(API_SCOPE, (match) => `${match}${routes}`),
];

const kind_routes_injection = (generator: SecureGenerator): FileInjection => {
  const { target, generate } = generator,
    controller = generate.http_controller,
    path = kindPath(generator),
    file = join(target.WebDir, "lib", target.WebLib, "router.ex"),
    routes =
      `\nget "${path}", ${controller}, :index` +
      `\npost "${path}", ${controller}, :create` +
      `\ndelete "${path}/:id", ${controller}, :delete` +
      `\npost "${path}/:id/vault_token", ${controller}, :mint_token`;
  return { file, injection: after_api_scope(`"${path}", ${controller}`, routes) };
};

const vault_scope_injection = (generator: SecureGenerator): FileInjection => {
  const file = join(webLibDir(generator), "router.ex"),
    scope = `  pipeline :vault_api do
    plug(:accepts, ["json"])
  end

  scope "/vault_api", ${webModule(generator)} do
    pipe_through(:vault_api)
    post("/reveal", VaultIoController, :reveal)
    post("/write", VaultIoController, :write)
  end

`;
  return {
    file,
    injection: [
      InjectType.REPLACE,
      /^  pipeline :api do/m,
      (content: string) =>
        content.includes("VaultIoController")
          ? content
          : content.replace(/^  pipeline :api do/m, `${scope}  pipeline :api do`),
    ],
  };
};

const step_up_injection = (generator: SecureGenerator): FileInjection => {
  const file = join(webLibDir(generator), "router.ex"),
    routes =
      `\nget "/vault/step_up", VaultStepUpController, :status` +
      `\npost "/vault/step_up/password", VaultStepUpController, :password` +
      `\npost "/vault/step_up/challenge", VaultStepUpController, :challenge` +
      `\npost "/vault/step_up/passkey", VaultStepUpController, :passkey`;
  return { file, injection: after_api_scope("VaultStepUpController", routes) };
};

const inject_routers = (generator: SecureGenerator) => {
  const byFile = new Map<string, Injection[]>();
  [
    kind_routes_injection(generator),
    vault_scope_injection(generator),
    step_up_injection(generator),
  ].forEach(({ file, injection }) => byFile.set(file, [...(byFile.get(file) || []), injection]));
  return Promise.all(
    [...byFile].map(([file, injections]) =>
      inject_file({ file, injections }, "inject_vault_routers"),
    ),
  );
};

const inject_token_store = ({ AppData }: SecureGenerator) => {
  const { LibDir, AppNameSnake, AppNameCamel } = AppData,
    file = join(LibDir, "lib", AppNameSnake, "application.ex"),
    child = `${AppNameCamel}.Vault.TokenStore.Keeper`,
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

const devKeys = ({ AppNameSnake, AppNameCamel }: SecureGenerator["AppData"], _env: string) => `
# ** VAULT **
config :${AppNameSnake}, ${AppNameCamel}.Vault,
  token_seed: "${key()}",
  encryption_key: "${key()}",
  origin: "${VAULT_DEV_ORIGIN}"
`;

const runtimeVault = ({ AppNameSnake, AppNameCamel }: SecureGenerator["AppData"]) => `
# ** VAULT **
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

const VAULT_MARKER = "# ** VAULT **";

const appendOnce = (file: string, text: string, caller: string) =>
  existsSync(file) ? append_once(file, VAULT_MARKER, text, caller) : [];

const inject_vault_config = ({ AppData }: SecureGenerator) => {
  const { UmbrellaDir } = AppData,
    config = join(UmbrellaDir, "config");
  return Promise.all([
    appendOnce(join(config, "dev", "config.exs"), devKeys(AppData, "dev"), "inject_vault_config"),
    appendOnce(join(config, "test", "config.exs"), devKeys(AppData, "test"), "inject_vault_config"),
    appendOnce(join(config, "runtime.exs"), runtimeVault(AppData), "inject_vault_config"),
  ]);
};

const inject_vault = (generator: SecureGenerator) =>
  Promise.all([
    inject_routers(generator),
    inject_token_store(generator),
    inject_vault_config(generator),
  ]);

export { inject_vault, VAULT_DEV_ORIGIN, kindPath };
