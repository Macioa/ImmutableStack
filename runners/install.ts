/**
 * Installs a project's dependencies from the known-good locks: seeds mix.lock or apps/pnpm-lock.yaml
 * (utils/known_good_locks), then runs mix deps.get or pnpm install. Both skip pnpm's recheck of its
 * stored files (mix deps.get runs pnpm install too); the project's own pnpm settings keep it on.
 *
 * @module runners/install
 * @example
 * ```ts
 * import { mix_deps_get, pnpm_install } from "@/runners/install";
 * await mix_deps_get(UmbrellaDir, "add_queue", { skipUi: true });
 * await pnpm_install(join(UmbrellaDir, "apps"), "add_ui");
 * ```
 */
import { join } from "path";
import { execute } from "@/runners";
import { seed_mix_lock, seed_pnpm_lock } from "@/utils/known_good_locks";

type MixDepsGetOptions = { skipUi?: boolean; env?: NodeJS.ProcessEnv };

const SKIP_STORE_RECHECK = { pnpm_config_verify_store_integrity: "false" };

const mix_deps_get = (
  UmbrellaDir: string,
  caller: string,
  { skipUi = false, env = process.env }: MixDepsGetOptions = {},
) => {
  const _seeded = seed_mix_lock(UmbrellaDir),
    _pnpmSeeded = skipUi ? [] : seed_pnpm_lock(join(UmbrellaDir, "apps"));
  return execute(
    {
      command: "mix deps.get",
      dir: UmbrellaDir,
      env: { ...env, ...SKIP_STORE_RECHECK, ...(skipUi ? { SKIP_UI_INSTALL: "1" } : {}) },
    },
    caller,
  );
};

const pnpm_install = (appsDir: string, caller: string) => {
  const _seeded = seed_pnpm_lock(appsDir);
  return execute(
    { command: "pnpm install", dir: appsDir, env: { ...process.env, ...SKIP_STORE_RECHECK } },
    caller,
  );
};

export { mix_deps_get, pnpm_install };
