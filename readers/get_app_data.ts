/**
 * Builds AppData for the umbrella project found from the current dir: app names, dirs, database, auth, web APIs, UIs and mobile apps. The result is cached per process.
 *
 * @module readers/get_app_data
 * @example
 * ```ts
 * import { getAppData } from "@/readers/get_app_data";
 * const appData = await getAppData();
 * ```
 */
import { readFile, readdir, stat } from "fs/promises";
import path from "path";
import { log } from "@/utils/logger";
import { existsSync } from "fs";
import { Database } from "@/utils/database";
import { getDatabase } from "./get_database";

type AppNames = {
  AppNameCamel: string;
  AppNameSnake: string;
  AppNameCaps: string;
};
type AppDirs = {
  AppDir: string;
  LibDir: string;
  TypescriptDir: string;
  UiDirs: string[];
  MobileDirs: string[];
  WebApiDirs: string[];
  WebDir: string;
  UmbrellaDir: string;
  DockerDir: string;
  SharedDir: string;
  ComponentsDir: string;
  BuildDir: string;
};
/** The auth API app (<app>_auth, AuthWeb): its folder, lib, test and migration dirs, the shared account UI dir, its OTP app atom and its repo (<App>.AuthRepo) */
type AppAuth = {
  AuthApp: string;
  AuthAppAtom: string;
  AuthRepo: string;
  AuthAppDir: string;
  AuthLibDir: string;
  AuthTestDir: string;
  /** The shared account UI components: <LibDir>/lib/typescript/components/auth/account */
  AuthAccountUiDir: string;
  /** The auth repo's migrations: <app>_auth_db/priv/auth_repo/migrations */
  AuthMigrationsDir: string;
};
type AppDb = {
  Database: Database;
};
type AppData = AppNames & AppDirs & AppAuth & AppDb;

const sortByBirthtime = (results: Array<{ path: string; birthtime: Date } | null>): string[] =>
  results
    .filter((p): p is { path: string; birthtime: Date } => p !== null)
    .sort((a, b) => a.birthtime.getTime() - b.birthtime.getTime())
    .map((p) => p.path);

const birthtimeEntry = async (dirPath: string) => {
  const stats = await stat(dirPath);
  return { path: dirPath, birthtime: stats.birthtime };
};

const hasRouterIn = async (libPath: string) => {
  const libEntries = await readdir(libPath, { withFileTypes: true });
  return libEntries
    .filter((libEntry) => libEntry.isDirectory())
    .some((libEntry) => existsSync(path.join(libPath, libEntry.name, "router.ex")));
};

const webApiEntry = async (dirPath: string) => {
  const libPath = path.join(dirPath, "lib");
  if (!existsSync(libPath)) return null;
  if (!(await hasRouterIn(libPath))) return null;
  return birthtimeEntry(dirPath);
};

/** A UI is a Vite project; read from disk, since UIs are added after AppData is built (init, add_ui) */
const isViteProject = (dir: string) => existsSync(path.join(dir, "vite.config.ts"));

async function findViteProjects(appsDir: string): Promise<string[]> {
  if (!existsSync(appsDir)) return [];

  const entries = await readdir(appsDir, { withFileTypes: true }),
    results = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const dirPath = path.join(appsDir, entry.name);
          if (!isViteProject(dirPath)) return null;

          return birthtimeEntry(dirPath);
        }),
    );

  return sortByBirthtime(results);
}

/** A mobile (Expo) app sits beside the UIs in apps/: a folder whose app.json holds an expo config */
const mobileEntry = async (dirPath: string) => {
  const appJson = path.join(dirPath, "app.json");
  if (!existsSync(appJson)) return null;
  if (!(await readFile(appJson, "utf8")).includes('"expo"')) return null;
  return birthtimeEntry(dirPath);
};

async function findMobileProjects(appsDir: string): Promise<string[]> {
  if (!existsSync(appsDir)) return [];

  const entries = await readdir(appsDir, { withFileTypes: true }),
    results = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => mobileEntry(path.join(appsDir, entry.name))),
    );

  return sortByBirthtime(results);
}

async function findPhoenixWebApis(appsDir: string): Promise<string[]> {
  if (!existsSync(appsDir)) return [];

  const entries = await readdir(appsDir, { withFileTypes: true }),
    results = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const dirPath = path.join(appsDir, entry.name);
          if (!existsSync(path.join(dirPath, "mix.exs"))) return null;

          return webApiEntry(dirPath);
        }),
    );

  return sortByBirthtime(results);
}

const getAuth = (
  { AppDir, LibDir }: AppDirs,
  { AppNameSnake, AppNameCamel }: AppNames,
): AppAuth => {
  const AuthApp = `${AppNameSnake}_auth`,
    AuthAppDir = path.join(AppDir, AuthApp);
  return {
    AuthApp,
    AuthAppAtom: `:${AuthApp}`,
    AuthRepo: `${AppNameCamel}.AuthRepo`,
    AuthAppDir,
    AuthLibDir: path.join(AuthAppDir, "lib", AuthApp),
    AuthTestDir: path.join(AuthAppDir, "test", AuthApp),
    AuthAccountUiDir: path.join(LibDir, "lib/typescript/components/auth/account"),
    AuthMigrationsDir: path.join(AppDir, `${AppNameSnake}_auth_db`, "priv/auth_repo/migrations"),
  };
};

const getDirs = async (
  AppNameSnake: string,
  home: boolean = true,
  Database?: Database,
): Promise<AppDirs & AppDb> => {
  const curDir = process.cwd(),
    UmbrellaDir = home ? curDir : path.join(curDir, `${AppNameSnake}_umbrella`),
    AppDir = path.join(UmbrellaDir, "apps"),
    LibDir = path.join(AppDir, AppNameSnake),
    DockerDir = path.join(UmbrellaDir, "docker"),
    [UiDirs, MobileDirs, WebApiDirs] = await Promise.all([
      findViteProjects(AppDir),
      findMobileProjects(AppDir),
      findPhoenixWebApis(AppDir),
    ]);

  return {
    AppDir,
    LibDir,
    TypescriptDir: path.join(LibDir, "lib", "typescript"),
    UiDirs,
    MobileDirs,
    WebApiDirs,
    WebDir: path.join(AppDir, `${AppNameSnake}_web`),
    UmbrellaDir,
    DockerDir,
    SharedDir: path.join(DockerDir, "shared"),
    ComponentsDir: path.join(DockerDir, "components"),
    BuildDir: path.join(DockerDir, "build"),
    Database: Database || getDatabase(path.join(AppDir, AppNameSnake)),
  };
};

/** A UI's or a mobile app's folder in apps/: my_app_ui, my_app_driver_mobile */
const appFolder = (
  { AppNameSnake, AppDir }: Pick<AppData, "AppNameSnake" | "AppDir">,
  name: string,
) => {
  const app = `${AppNameSnake}_${name}`;
  return { app, dir: path.join(AppDir, app) };
};

const getNames = (AppNameCamel: string) => {
  const AppNameSnake = AppNameCamel?.replace(/([A-Z])/g, "_$1")
      ?.toLowerCase()
      ?.slice(1),
    AppNameCaps = AppNameSnake.toUpperCase();
  return { AppNameSnake, AppNameCaps, AppNameCamel };
};

const appDataFromAppnNameCamel = async (AppNameCamel: string) => {
  const names = getNames(AppNameCamel),
    dirs = await getDirs(names.AppNameSnake);
  return { ...names, ...dirs, ...getAuth(dirs, names) };
};

const appDataFromAppnNameSnake = async (
  AppNameSnake: string,
  home: boolean = true,
  Database?: Database,
) => {
  const AppNameCamel = AppNameSnake?.replace(/_([a-z])/g, (g) => g[1].toUpperCase())?.replace(
      /^./,
      (g) => g.toUpperCase(),
    ),
    names = getNames(AppNameCamel),
    dirs = await getDirs(names.AppNameSnake, home, Database);
  return { ...names, ...dirs, ...getAuth(dirs, names) };
};

const readAppData = async (): Promise<AppData | null> => {
  log({ level: 8 }, `Getting App Data from mix.exs in ${process.cwd()}`);
  if (!existsSync("mix.exs")) return null;

  const fileContent = await readFile("mix.exs", "utf-8"),
    AppNameCamel = fileContent.match(/(?<=defmodule\s+)\w+(?=\.Umbrella\.MixProject)/)?.[0] || "";

  return appDataFromAppnNameCamel(AppNameCamel) as Promise<AppData>;
};

let APPDATA: Promise<AppData | null> | AppData = readAppData();

const setAppData = (AppData: AppData) => {
  APPDATA = AppData;
};

const getAppData = () => (APPDATA ? (APPDATA as Promise<AppData>) : readAppData());

export {
  getAppData,
  isViteProject,
  appFolder,
  appDataFromAppnNameCamel,
  appDataFromAppnNameSnake,
  setAppData,
};
export type { AppData, AppAuth, AppDb, AppDirs, AppNames };
