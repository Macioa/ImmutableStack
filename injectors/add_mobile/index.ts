/**
 * Injectors for add_mobile: Expo packages and scripts in package.json, the dockerignore and dev CORS for the Expo port.
 * The generated dev CORS config is swapped for its mobile form; one reformatted since gets the Expo port
 * spliced in after the last node port (4300, or 4200 in older projects).
 *
 * @module injectors/add_mobile/index
 * @example
 * ```ts
 * import { inject_mobile_packages } from "@/injectors/add_mobile";
 * inject_mobile_packages(appData, names, scaffold);
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import type { MobileNames } from "@/utils/mobile_names";
import { devCorsConfig, EXPO_PORT } from "@/utils/cors";
import { withScripts } from "@/generators/add_ui/gen_update_apps_package_json";

type Deps = Record<string, string>;

const readJson = (file: string) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});

/**
 * Only the versions known: a later mobile app (its scaffold already replaced) keeps the ones there
 */
const known = (deps: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(deps).filter(([, version]) => version)) as Deps;

const exactReactForNativeRendererSharedByEveryUi = (scaffold: Deps) => scaffold.react;

/**
 * The Expo SDK's versions: the packages create-expo-app chose, then react-native-web and the web runtime
 * at the versions that SDK bundles (expo/bundledNativeModules.json, once expo is installed)
 */
const expoDeps = (scaffold: Deps, bundled: Deps = {}, current: Deps = {}): Deps =>
  known({
    expo: scaffold.expo,
    "expo-status-bar": scaffold["expo-status-bar"],
    "react-native": scaffold["react-native"],
    "react-native-web": bundled["react-native-web"] || current["react-native-web"] || "*",
    "@expo/metro-runtime": bundled["@expo/metro-runtime"] || current["@expo/metro-runtime"] || "*",
    react: exactReactForNativeRendererSharedByEveryUi(scaffold),
    "react-dom": bundled["react-dom"] || scaffold.react,
  });

/**
 * pnpm start:mobile, android:mobile, export:mobile, typecheck:mobile. Not dev:/build:/test:, which pnpm dev,
 * build and test run for every UI: Expo's dev server is interactive, and a mobile build is the dockerfile's.
 */
const mobileScripts = ({ name, app }: MobileNames) => ({
  [`start:${name}`]: `cd ${app} && expo start`,
  [`android:${name}`]: `cd ${app} && expo start --android`,
  [`export:${name}`]: `cd ${app} && expo export --platform web`,
  [`typecheck:${name}`]: `cd ${app} && tsc --noEmit`,
});

/** Existing keys keep their place, so a re-run leaves the file as it was */
const withMobile = (names: MobileNames, scaffold: Deps, bundled: Deps) => (content: string) => {
  const pkg = JSON.parse(content),
    scripts = withScripts(pkg.scripts, mobileScripts(names)),
    dependencies = { ...pkg.dependencies, ...expoDeps(scaffold, bundled, pkg.dependencies) };
  return JSON.stringify({ ...pkg, scripts, dependencies }, null, 2);
};

/**
 * scaffold: the package.json create-expo-app wrote, read before it is replaced with scripts only
 */
const inject_mobile_packages = ({ AppDir }: AppData, names: MobileNames, scaffold: Deps) => {
  const bundled = readJson(join(AppDir, "node_modules", "expo", "bundledNativeModules.json")),
    injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withMobile(names, scaffold, bundled)]];
  return inject_file({ file: join(AppDir, "package.json"), injections }, "inject_mobile_packages");
};

/**
 * Native folders and Expo's cache stay out of the build context: the dockerfile runs expo prebuild itself
 */
const MOBILE_IGNORE = ["**/.expo", "apps/*/android", "apps/*/ios"];

const withMobileIgnores = (content: string) => {
  const missing = MOBILE_IGNORE.filter((line) => !content.split(/\r?\n/).includes(line));
  return missing.length ? `${content.trimEnd()}\n${missing.join("\n")}\n` : content;
};

const inject_mobile_dockerignore = ({ UmbrellaDir }: AppData) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withMobileIgnores]];
  return inject_file(
    { file: join(UmbrellaDir, ".dockerignore"), injections },
    "inject_mobile_dockerignore",
  );
};

const withExpoOrigin = (app: string) => (content: string) => {
  const generated = devCorsConfig(app);
  if (content.includes(`${EXPO_PORT}`)) return content;
  if (content.includes(generated))
    return content.replace(generated, devCorsConfig(app, { mobile: true }));
  return content.replace(/(\b4[23]00)(\s*\|)/, `$1, ${EXPO_PORT}$2`);
};

const inject_mobile_cors = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withExpoOrigin(AppNameSnake)]];
  return inject_file(
    { file: join(UmbrellaDir, "config", "dev", "config.exs"), injections },
    "inject_mobile_cors",
  );
};

export { inject_mobile_packages, inject_mobile_dockerignore, inject_mobile_cors, EXPO_PORT };
