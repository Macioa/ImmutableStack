/**
 * The secure_gen command's operations: read the secure genfile (auth_tags required), require the auth
 * app, then write the vault: Elixir core, the kind's schema/context/controllers, router/config wiring,
 * the vault origin app and the React components. Separate from gen: it writes no Redux slice and no
 * request that carries a secret value.
 *
 * @module composite/secure_gen/command
 * @example
 * ```ts
 * import { run_secure_gen } from "@/composite/secure_gen/command";
 * await run_secure_gen(".secure_genfile_api_key.ts", { quick: true });
 * ```
 */
import { has_auth_app } from "@/composite/add_auth";
import { readSecureGenFile, SecureGenerator } from "@/readers/secure_genfile";
import { getAppData } from "@/readers/get_app_data";
import { inject_gen_api_auth } from "@/injectors/gen_phoenix/inject_gen_api_auth";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { gen_vault_core } from "@/generators/secure_gen/gen_vault_core";
import { gen_vault_entity } from "@/generators/secure_gen/gen_vault_entity";
import { gen_vault_controllers } from "@/generators/secure_gen/gen_vault_controllers";
import { gen_vault_origin } from "@/generators/secure_gen/gen_vault_origin";
import { gen_vault_react } from "@/generators/secure_gen/gen_vault_react";
import { inject_vault } from "@/injectors/secure_gen/inject_vault";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { timed } from "@/utils/profile";

type RunSecureGenOptions = { quick: boolean };

const require_auth_app = ({ AppData, auth_tags }: SecureGenerator) => {
  if (!has_auth_app(AppData))
    throw new Error(
      `auth_tags ${JSON.stringify(auth_tags)} need the auth app: run immutable -add_auth first`,
    );
};

// An add_api target signs users in with its own ApiAuth plug: the same setup gen makes for auth_tags
const api_auth = ({ AppData, target, auth_tags }: SecureGenerator) =>
  inject_gen_api_auth({
    AppData,
    target,
    generate: { http_controller: { name: "", routes: [], auth_tags } },
  } as unknown as ImmutableGenerator);

const run_secure_gen = async (filePath: string, { quick }: RunSecureGenOptions) => {
  start_quick_mode((await getAppData())?.AppNameSnake || "app", "secure_gen", { quick });
  log({ level: 1, color: "GREEN" }, `\n\n Reading secure genfile...\n\n`);
  const generator = await timed("read secure genfile", () => readSecureGenFile(filePath)),
    { name, AppData } = generator,
    { UmbrellaDir, AppNameCaps } = AppData;
  require_auth_app(generator);
  setUmbrellaDirCache(UmbrellaDir);

  await run_command(async () => {
    log({ level: 1, color: "BLUE" }, `\nGenerating vault server components...`);
    // The four write disjoint files (api_auth touches the router too); inject_vault edits the
    // router after api_auth, so it alone stays sequential.
    await timed("vault phoenix", async () => {
      await Promise.all([
        api_auth(generator),
        gen_vault_entity(generator),
        gen_vault_core(generator),
        gen_vault_controllers(generator),
      ]);
      return inject_vault(generator);
    });

    log({ level: 1, color: "BLUE" }, `\nGenerating vault origin and front end components...`);
    await timed("vault front end", () =>
      Promise.all([gen_vault_origin(generator), gen_vault_react(generator)]),
    );
  });

  writeLog(UmbrellaDir, `secure_generate_${name.singleSnake}`);

  log(
    { level: 1, color: "GREEN" },
    `\nSecure generation complete.\n\nGenerated ${name.pluralUpperCamel} vault`,
  );
  log({ level: 1, color: "TEAL" }, `    in ${AppNameCaps} App\n`);
  log(
    { level: 2, color: "YELLOW" },
    "\nRun migrations, then start the vault origin next to the UI:",
  );
  log({ level: 4, color: "BLUE" }, `    mix ecto.migrate`);
  log(
    { level: 4, color: "BLUE" },
    `    node apps/${AppData.AppNameSnake}_vault/server.mjs   (http://localhost:4100)\n`,
  );
};

export { run_secure_gen };
