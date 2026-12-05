import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";
import { add_auth_fake_auth_server } from "@/generators/add_auth/add_auth_account";
import {
  find_mobile_dirs,
  is_mobile_dir,
  add_auth_mobile_sign_in,
  add_auth_mobile_app,
  add_auth_mobile_env,
} from "./add_auth_mobile_wiring";

const AUTH_UI_DEPENDENCIES = {
  antd: "^5.29.3",
  "@ant-design/icons": "^5.6.1",
  // antd 5 static Modal/message render nothing under React 19 without it
  "@ant-design/v5-patch-for-react-19": "^1.0.3",
  // Browser half of passkeys, shipped inside the hex package
  ithibati: "file:../deps/ithibati",
};
// Browser tests drive passkeys through Chromium's virtual authenticator
const AUTH_UI_DEV_DEPENDENCIES = { playwright: "1.64.1" };

const sorted = (deps: Record<string, string>) =>
  Object.fromEntries(Object.entries(deps).sort(([a], [b]) => a.localeCompare(b)));

// add_auth generates the UserMenu into the shared TypeScript lib; its presence means auth exists
const has_auth_ui = ({ LibDir }: AppData) =>
  existsSync(join(LibDir, "lib/typescript/components/UserMenu.tsx"));

// The auth components use antd; add it before dependencies are installed for the apps workspace
const add_auth_ui_dependencies = async ({ AppDir }: AppData) => {
  const file = join(AppDir, "package.json");
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  const dependencies = sorted({ ...pkg.dependencies, ...AUTH_UI_DEPENDENCIES });
  const devDependencies = sorted({ ...pkg.devDependencies, ...AUTH_UI_DEV_DEPENDENCIES });
  writeFileSync(
    file,
    `${JSON.stringify({ ...pkg, dependencies, devDependencies }, null, 2)}\n`,
    "utf8",
  );
  return [file];
};

// Applies the injections only once, so wiring a UI twice changes nothing
const inject_once = (file: string, marker: string, injections: Injection[], caller: string) =>
  readFileSync(file, "utf8").includes(marker)
    ? Promise.resolve([file])
    : inject_file({ file, injections }, caller);

// UserMenu reads the signed in user from the UserStore slice
const add_auth_ui_store = (uiDir: string) =>
  inject_once(
    join(uiDir, "src/store/index.tsx"),
    "UserStore: UserReducer",
    [
      [
        InjectType.AFTER,
        /import type \{ RequestsStoreState \} from "@requests\/index";/,
        `\nimport { UserReducer } from "@state/User";\nimport type { UserStoreState } from "@state/User";`,
      ],
      [InjectType.AFTER, /requestsStore: RequestsStoreState;/, `\n  UserStore: UserStoreState;`],
      [InjectType.AFTER, /requestsStore: requestReducer,/, `\n    UserStore: UserReducer,`],
    ],
    "add_auth_ui_store",
  );

// Account icon with sign in / register in the top right of the UI's main page.
// It brings antd and the auth dialogs, so it loads after first paint.
const add_auth_ui_app = (uiDir: string) =>
  inject_once(
    join(uiDir, "src/App.tsx"),
    "<UserMenu",
    [
      [
        InjectType.AFTER,
        /import \{ PhoenixSocketProvider \} from "@utils\/PhoenixSocketContext";/,
        `\nimport { lazy, Suspense } from "react";`,
      ],
      [
        InjectType.AFTER,
        /import ['"]\.\/App\.css['"];?/,
        `\n\n// The account menu brings antd and the auth dialogs; load it after first paint\nconst UserMenu = lazy(() =>\n  import("@components/UserMenu").then(({ UserMenu }) => ({ default: UserMenu })),\n);`,
      ],
      [
        InjectType.AFTER,
        /<Provider store=\{\w+\}>/,
        `\n<Suspense fallback={<span className="user-menu user-menu-placeholder" />}>\n  <UserMenu />\n</Suspense>`,
      ],
    ],
    "add_auth_ui_app",
  );

// The recovery-code dialog and toasts are antd statics, which React 19 needs patched
const add_auth_ui_main = (uiDir: string) =>
  inject_once(
    join(uiDir, "src/main.tsx"),
    "v5-patch-for-react-19",
    [
      [
        InjectType.AFTER,
        /import \{ createRoot \} from ['"]react-dom\/client['"];?/,
        `\n// antd 5 static Modal/message need this to render under React 19.\nimport '@ant-design/v5-patch-for-react-19'`,
      ],
    ],
    "add_auth_ui_main",
  );

// A UI already wired for auth renders the UserMenu in its App
// A mobile app signs in through its SignIn panel
const ui_has_auth = (uiDir: string) => {
  const app = join(uiDir, "src/App.tsx");
  return existsSync(app) && /<UserMenu|<SignIn/.test(readFileSync(app, "utf8"));
};

// A mobile app shares the UIs' store setup, but signs in through a React Native panel
const add_auth_to_mobile = async (dir: string, { ApiPort }: { ApiPort?: number }) =>
  [
    await add_auth_ui_store(dir),
    await add_auth_mobile_sign_in(dir),
    await add_auth_mobile_app(dir),
    await add_auth_mobile_env(dir, { ApiPort }),
  ].flat(2);

// Adds the auth component to one UI or mobile app, given its folder (apps/<app>_<ui>)
const add_auth_to_ui = async (
  uiDir: string,
  { AppNameCamel, ApiPort }: Pick<AppData, "AppNameCamel"> & { ApiPort?: number },
) =>
  is_mobile_dir(uiDir)
    ? add_auth_to_mobile(uiDir, { ApiPort })
    : [
        await add_auth_ui_store(uiDir),
        await add_auth_ui_app(uiDir),
        await add_auth_ui_main(uiDir),
        await add_auth_fake_auth_server(uiDir, { AppNameCamel }),
      ].flat();

// Adds the auth component to the given UIs (default: every UI and mobile app in the project)
const add_auth_to_all_uis = async (
  appData: AppData & { ApiPort?: number },
  { uiDirs = [...appData.UiDirs, ...find_mobile_dirs(appData)] }: { uiDirs?: string[] } = {},
) => (await Promise.all(uiDirs.map((uiDir) => add_auth_to_ui(uiDir, appData)))).flat();

export { add_auth_ui_dependencies, add_auth_to_ui, add_auth_to_all_uis, has_auth_ui, ui_has_auth };
