/**
 * Adds a database app <app>_<name>_db holding its Repo to the umbrella, with optional aspects such as time series or vector.
 *
 * @module composite/add_db/index
 * @example
 * ```ts
 * import { add_db } from "@/composite/add_db";
 * await add_db(appData, "events", { aspects: ["time_series"], usedBy: [] });
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { dbAppData, DbAspect, DB_ASPECTS } from "@/utils/db_names";
import {
  add_db_mix_exs,
  add_db_application,
  add_db_repo,
  add_db_project_files,
  add_db_aspect_migrations,
  add_db_data_case,
  add_db_time_series_adapter,
  add_db_vector_adapter,
} from "@/generators/add_db";
import {
  inject_db_to_umbrella_mix,
  inject_db_dep,
  inject_db_config_root,
  inject_db_component,
  inject_db_env_configs,
  inject_db_runtime_config,
  inject_db_connections,
  inject_main_db_extras,
} from "@/injectors/add_db";
import { inject_packages_to_dep_manager } from "@/injectors/release";
import { log } from "@/utils/logger";
import { timed } from "@/utils/profile";
import { sync_docker } from "@/composite/init_docker";

type AddDbOptions = {
  aspects?: DbAspect[];
  /** Umbrella app dirs that use the database: they depend on it and start it. The main database always serves the core app. */
  usedBy?: string[];
  /** false when the caller moves packages to config :imm_dep_manager itself, at its end (add_auth) */
  movePackages?: boolean;
};

const ADAPTERS = { time_series: add_db_time_series_adapter, vector: add_db_vector_adapter };

const checkAspects = ({ Database }: AppData, aspects: DbAspect[]) => {
  const unknown = aspects.filter((a) => !DB_ASPECTS.includes(a)),
    sqliteOnlyServesStandardDbs = Database === "sqlite";
  if (unknown.length)
    throw new Error(
      `Unknown database aspect: ${unknown.join(", ")}. Known: ${DB_ASPECTS.join(", ")}`,
    );
  if (aspects.length && sqliteOnlyServesStandardDbs)
    throw new Error(
      `-${aspects.join(" -")} needs Postgres; SQLite projects support standard databases only`,
    );
};

/**
 * immutable -add_db <name> [-time_series] [-vector]: a database as its own umbrella app and component,
 * <app>_<name>_db holding <App>.<Name>Repo. Running it again over the same project adds only what is missing.
 */
const add_db = async (
  appData: AppData,
  name: string,
  { aspects = [], usedBy = [], movePackages = true }: AddDbOptions = {},
) => {
  const _checked = checkAspects(appData, aspects),
    dbData = dbAppData(appData, name, aspects),
    { OtpApp, Repo, Main, LibDir } = dbData,
    _logged = log(
      { level: 2, color: "BLUE" },
      `\nAdding database ${OtpApp} (${Repo})${aspects.length ? ` with ${aspects.join(", ")}` : ""}...`,
    ),
    generators = await timed("db generators", () =>
      Promise.all([
        add_db_mix_exs(dbData),
        add_db_application(dbData),
        add_db_repo(dbData),
        add_db_project_files(dbData),
        add_db_aspect_migrations(dbData),
        Main ? add_db_data_case(dbData) : Promise.resolve([]),
        ...aspects.map((aspect) => ADAPTERS[aspect](dbData)),
      ]),
    ),
    configExsInjectedSequentially = [
      await inject_db_config_root(dbData),
      await inject_db_component(dbData),
    ],
    separateFileInjectors = await timed("db injectors", () =>
      Promise.all([
        inject_db_to_umbrella_mix(dbData),
        inject_db_env_configs(dbData),
        inject_db_runtime_config(dbData),
        inject_db_connections(dbData),
        ...[...(Main ? [LibDir] : []), ...usedBy].map((dir) => inject_db_dep(dbData, dir)),
      ]),
    ),
    extras = Main ? await inject_main_db_extras(dbData) : [],
    appAndPhoenixEctoPackagesToDepManager = movePackages
      ? await inject_packages_to_dep_manager(appData)
      : [],
    postgresDockerfileAndComposeFiles = await sync_docker(appData);

  log({ level: 2, color: "GREEN" }, `\nDatabase ${OtpApp} added.`);
  return [
    ...generators,
    ...configExsInjectedSequentially,
    ...separateFileInjectors,
    ...extras,
    ...appAndPhoenixEctoPackagesToDepManager,
    ...postgresDockerfileAndComposeFiles,
  ].flat(3);
};

export { add_db };
export type { AddDbOptions };
