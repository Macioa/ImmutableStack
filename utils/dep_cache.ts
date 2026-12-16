/**
 * Dependency Cache: Shares one dependency cache across initialized projects
 * - Phoenix: deps and _build are linked into the cache, existing ones are reused
 * - deps and _build are keyed by database (sqlite, postgres): their dep sets differ
 *   (ecto_sqlite3/exqlite vs postgrex), and one shared folder can hold only one of them
 * - _build is also keyed by Elixir/OTP version so toolchains never share binaries
 * - React: pnpm keeps one store in the cache and links packages into node_modules,
 * apps/pnpm-workspace.yaml points the store at the cache with preferOffline
 * - covers sqlite: ecto_sqlite3/exqlite (and its NIF) are cached like any dep
 *
 * @module utils/dep_cache
 * @example
 * ```ts
 * import { link_dep_cache } from "@/utils/dep_cache";
 * link_dep_cache(appData, { cacheDir: "~/.immutable_dep_cache" });
 * ```
 */
import { execSync } from "child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";

const DEFAULT_CACHE_DIR = join(homedir(), ".immutable_dep_cache");

const VERSION_PATTERN = /Elixir ([\d.]+) \(compiled with Erlang\/OTP (\d+)\)/;

const toolchainKey = () => {
  try {
    const [, elixir, otp] =
      execSync("elixir --version", { encoding: "utf8" }).match(VERSION_PATTERN) || [];
    return elixir ? `elixir-${elixir}-otp${otp}` : "elixir-unknown";
  } catch {
    return "elixir-unknown";
  }
};

/** Phoenix dependency folders and their cache subfolders, one set per database */
const mixLinks = ({ UmbrellaDir, Database }: AppData) => [
  { link: join(UmbrellaDir, "deps"), target: join("mix_deps", Database) },
  { link: join(UmbrellaDir, "_build"), target: join("mix_build", toolchainKey(), Database) },
];

const isLinked = (path: string) => existsSync(path) && lstatSync(path).isSymbolicLink();

/** Junctions need no admin rights on Windows and act as plain dir symlinks elsewhere */
const linkDir = (target: string, link: string) => {
  mkdirSync(target, { recursive: true });
  if (isLinked(link)) return;
  rmSync(link, { recursive: true, force: true });
  symlinkSync(target, link, "junction");
};

const pnpmSettings = (cacheDir: string) =>
  `storeDir: ${join(cacheDir, "pnpm_store").replace(/\\/g, "/")}\npreferOffline: true\n`;

const link_dep_cache = (
  appData: AppData,
  { cacheDir = DEFAULT_CACHE_DIR }: { cacheDir?: string } = {},
) => {
  log({ level: 1, color: "BLUE" }, `\n Linking dependencies to cache: ${cacheDir}\n`);
  mixLinks(appData).forEach(({ link, target }) => linkDir(join(cacheDir, target), link));
  appendFileSync(join(appData.AppDir, "pnpm-workspace.yaml"), pnpmSettings(cacheDir));
};

/** Projects initialized with -cache have deps linked into the cache */
const uses_dep_cache = ({ UmbrellaDir }: AppData) => isLinked(join(UmbrellaDir, "deps"));

export { link_dep_cache, uses_dep_cache, DEFAULT_CACHE_DIR };
