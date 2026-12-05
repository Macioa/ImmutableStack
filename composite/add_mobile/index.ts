import { existsSync, readFileSync, rmSync } from "fs";
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { execute as exec } from "@/runners";
import { log } from "@/utils/logger";
import { timed } from "@/utils/profile";
import { mobileNames, type MobileNames } from "@/utils/mobile_names";
import { gen_mobile_app } from "@/generators/add_mobile/gen_mobile_app";
import { gen_mobile_keys } from "@/generators/add_mobile/gen_mobile_keys";
import { gen_store } from "@/generators/init_react/gen_store";
import { gen_docker_shared_mobile } from "@/generators/init_docker/gen_docker_shared";
import { inject_mobile_packages, inject_mobile_dockerignore, inject_mobile_cors } from "@/injectors/add_mobile";
import { inject_component_to_config } from "@/injectors/release";
import { sync_docker } from "@/composite/init_docker";

// The Expo SDK every mobile app is made with: create-expo-app and its template, pinned together
const CREATE_EXPO_APP = "create-expo-app@5.0.0";
const EXPO_TEMPLATE = "blank-typescript@sdk-58";

// Files the template brings that the project keeps elsewhere: agent rules (AgentSync) and the license
const TEMPLATE_EXTRAS = [".claude", "AGENTS.md", "CLAUDE.md", "LICENSE", "App.tsx"];

// create-expo-app writes the assets and the SDK's package versions; everything else is regenerated
const scaffold = async ({ AppDir }: AppData, { app, dir }: MobileNames, { offline = false } = {}) => {
  const npx = offline ? "npx --prefer-offline --yes" : "npx --yes";
  const run = existsSync(dir)
    ? []
    : await exec({ command: `${npx} ${CREATE_EXPO_APP} ${app} --template ${EXPO_TEMPLATE} --no-install`, dir: AppDir }, "add_mobile");
  const scaffoldDeps = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).dependencies || {};
  TEMPLATE_EXTRAS.forEach((file) => rmSync(join(dir, file), { recursive: true, force: true }));
  return { run, scaffoldDeps };
};

// The same store as a UI's (gen_store), written once: entity generators wire their reducers into it
const mobileStore = (appData: AppData, { name, dir }: MobileNames) =>
  existsSync(join(dir, "src", "store", "index.tsx")) ? [] : gen_store(appData, name);

const pnpmInstall =({ AppDir }: AppData) => exec({ command: "pnpm install", dir: AppDir }, "add_mobile");

// immutable -add_mobile [name]: an Expo (React Native) app at apps/<app>_<name>, beside the UIs. It shares
// their Redux setup and the core app's lib/typescript code, renders on the web through react-native-web,
// and is a component (mobile: {:app, mobile: [:android, :ios]}) released on its own for Android or iOS.
// The first mobile app also adds the shared Android build stages (docker/shared/mobile.dockerfile).
const add_mobile = async (appData: AppData, raw?: string, { offline = false }: { offline?: boolean } = {}) => {
  const names = mobileNames(appData, raw);
  log({ level: 1, color: "BLUE" }, `\nAdding mobile app ${names.app} (Expo)...`);

  const { run, scaffoldDeps } = await timed("create-expo-app", () => scaffold(appData, names, { offline }));
  const files = await timed("mobile files", () =>
    Promise.all([gen_mobile_app(appData, names), mobileStore(appData, names), gen_mobile_keys(appData, names)])
  );

  // Expo's packages join apps/package.json; a second pass pins react-native-web to the installed SDK
  const packages = [await inject_mobile_packages(appData, names, scaffoldDeps)];
  const install = await timed("pnpm install", () => pnpmInstall(appData));
  const pinned = [await inject_mobile_packages(appData, names, scaffoldDeps)];
  const reinstall = await timed("pnpm install (pinned)", () => pnpmInstall(appData));

  const component = await inject_component_to_config(appData, {
    name: names.name,
    app: names.app,
    value: `{:${names.app}, mobile: [:android, :ios]}`,
  });
  const cors = await inject_mobile_cors(appData);
  const docker = [await gen_docker_shared_mobile(appData), await inject_mobile_dockerignore(appData), await sync_docker(appData)];

  return [run, files, packages, install, pinned, reinstall, component, cors, docker].flat(3);
};

export { add_mobile, CREATE_EXPO_APP, EXPO_TEMPLATE };
