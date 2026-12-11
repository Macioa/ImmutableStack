/**
 * Detects whether a project uses SQLite (ecto_sqlite3 in the core app deps or config) or Postgres.
 *
 * @module readers/get_database
 * @example
 * ```ts
 * import { getDatabase } from "@/readers/get_database";
 * const database = getDatabase(appData.LibDir);
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import { Database } from "@/utils/database";

const hasSqlite = (file: string) =>
  existsSync(file) && readFileSync(file, "utf8").includes(":ecto_sqlite3");

/**
 * Projects initialized with -sqlite carry ecto_sqlite3: in the core app deps, or, once
 * imm_dep_manager holds the packages, in config :imm_dep_manager, packages: (config/config.exs)
 */
const getDatabase = (LibDir: string): Database =>
  hasSqlite(join(LibDir, "mix.exs")) || hasSqlite(join(LibDir, "../../config/config.exs"))
    ? "sqlite"
    : "postgres";

export { getDatabase };
