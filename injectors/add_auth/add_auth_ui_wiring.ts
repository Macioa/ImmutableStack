/**
 * Wires auth into the UIs and mobile apps: dependencies, store, app and main entry changes.
 *
 * @module injectors/add_auth/add_auth_ui_wiring
 * @example
 * ```ts
 * import { add_auth_to_all_uis } from "@/injectors/add_auth/add_auth_ui_wiring";
 * add_auth_to_all_uis(appData);
 * ```
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "@/utils/path";
import { inject_once, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";
import { add_auth_fake_auth_server } from "@/generators/add_auth/add_auth_account";
import {
  add_auth_mobile_sign_in,
  add_auth_mobile_app,
  add_auth_mobile_env,
} from "./add_auth_mobile_wiring";

/** antd 5 static Modal/message render nothing under React 19 without this patch */
const ANTD_REACT_19_PATCH = { "@ant-design/v5-patch-for-react-19": "^1.0.3" };
/** Browser half of passkeys, shipped inside the hex package */
const PASSKEY_BROWSER_CLIENT = { ithibati: "file:../deps/ithibati" };
const AUTH_UI_DEPENDENCIES = {
  antd: "^5.29.3",
  "@ant-design/icons": "^5.6.1",
  ...ANTD_REACT_19_PATCH,
  ...PASSKEY_BROWSER_CLIENT,
};
/** Browser tests drive passkeys through Chromium's virtual authenticator */
const AUTH_UI_DEV_DEPENDENCIES = { playwright: "1.64.1" };

const sorted = (deps: Record<string, string>) =>
  Object.fromEntries(Object.entries(deps).sort(([a], [b]) => a.localeCompare(b)));

/** add_auth generates the UserMenu into the shared TypeScript lib; its presence means auth exists */
const has_auth_ui = ({ TypescriptDir }: AppData) =>
  existsSync(join(TypescriptDir, "components/UserMenu.tsx"));

/** The auth components use antd; add it before dependencies are installed for the apps workspace */
const add_auth_ui_dependencies = async ({ AppDir }: AppData) => {
  const file = join(AppDir, "package.json"),
    pkg = JSON.parse(readFileSync(file, "utf8")),
    dependencies = sorted({ ...pkg.dependencies, ...AUTH_UI_DEPENDENCIES }),
    devDependencies = sorted({ ...pkg.devDependencies, ...AUTH_UI_DEV_DEPENDENCIES });
  writeFileSync(
    file,
    `${JSON.stringify({ ...pkg, dependencies, devDependencies }, null, 2)}\n`,
    "utf8",
  );
  return [file];
};

/** The access token lives in the store only; boot trades the refresh cookie for one */
const connectStoreAuth = (content: string) =>
  content.replace(
    /\nexport \{ (\w+Store) \};/,
    "\n// The access token lives in this store only; boot trades the refresh cookie for one\nconnectAuth($1);\n\nexport { $1 };",
  );

/** UserMenu reads the signed in user from the UserStore slice */
const add_auth_ui_store = (uiDir: string) =>
  inject_once(
    join(uiDir, "src/store/index.tsx"),
    "UserStore: UserReducer",
    [
      [
        InjectType.AFTER,
        /import type \{ RequestsStoreState \} from "@requests\/index";/,
        `\nimport { UserReducer } from "@state/User";\nimport type { UserStoreState } from "@state/User";\nimport { connectAuth } from "@requests/User";`,
      ],
      [InjectType.AFTER, /requestsStore: RequestsStoreState;/, `\n  UserStore: UserStoreState;`],
      [InjectType.AFTER, /requestsStore: requestReducer,/, `\n    UserStore: UserReducer,`],
      [InjectType.REPLACE, /[\s\S]*/, connectStoreAuth],
    ],
    "add_auth_ui_store",
  );

/**
 * Account icon with sign in / register in the top right of the UI's main page.
 * It brings antd and the auth dialogs, so it loads after first paint.
 */
/** The UserMenu on the shared Home page every UI renders; added once */
const add_auth_ui_app = ({ TypescriptDir }: Pick<AppData, "TypescriptDir">) =>
  inject_once(
    join(TypescriptDir, "components/Home.tsx"),
    "<UserMenu",
    [
      [
        InjectType.AFTER,
        /import ['"]\.\/Home\.css['"];?/,
        `\nimport { lazy, Suspense } from "react";\n\n// The account menu brings antd and the auth dialogs; load it after first paint\nconst UserMenu = lazy(() => import("./UserMenu").then(({ UserMenu }) => ({ default: UserMenu })));`,
      ],
      [
        InjectType.AFTER,
        /const Home = \(\) => \(\s*<>/,
        `\n    <Suspense fallback={<span className="user-menu user-menu-placeholder" />}>\n      <UserMenu />\n    </Suspense>`,
      ],
    ],
    "add_auth_ui_app",
  );

/** The recovery-code dialog and toasts are antd statics, which React 19 needs patched */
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

/**
 * A UI or mobile app already wired for auth connects its own store to it (add_auth_ui_store);
 * the UserMenu and SignIn live on the shared Home pages, so they can't tell one app from another
 */
const ui_has_auth = (uiDir: string) => {
  const store = join(uiDir, "src/store/index.tsx");
  return existsSync(store) && /connectAuth\(/.test(readFileSync(store, "utf8"));
};

/** A mobile app shares the UIs' store setup, but signs in through a React Native panel */
const add_auth_to_mobile = async (
  dir: string,
  {
    AppDir,
    TypescriptDir,
    ApiPort,
  }: Pick<AppData, "AppDir" | "TypescriptDir"> & { ApiPort?: number },
) =>
  [
    await add_auth_ui_store(dir),
    await add_auth_mobile_sign_in({ TypescriptDir }),
    await add_auth_mobile_app({ TypescriptDir }),
    await add_auth_mobile_env(dir, { AppDir, ApiPort }),
  ].flat(2);

/** Adds the auth component to one UI or mobile app, given its folder (apps/<app>_<ui>) */
const add_auth_to_ui = async (
  uiDir: string,
  {
    AppNameCamel,
    AppDir,
    TypescriptDir,
    MobileDirs,
    ApiPort,
  }: Pick<AppData, "AppNameCamel" | "AppDir" | "TypescriptDir" | "MobileDirs"> & {
    ApiPort?: number;
  },
) =>
  MobileDirs.includes(uiDir)
    ? add_auth_to_mobile(uiDir, { AppDir, TypescriptDir, ApiPort })
    : [
        await add_auth_ui_store(uiDir),
        await add_auth_ui_app({ TypescriptDir }),
        await add_auth_ui_main(uiDir),
        await add_auth_fake_auth_server(uiDir, { AppNameCamel }),
      ].flat();

/** Adds the auth component to the given UIs (default: every UI and mobile app in the project) */
const add_auth_to_all_uis = async (
  appData: AppData & { ApiPort?: number },
  { uiDirs = [...appData.UiDirs, ...appData.MobileDirs] }: { uiDirs?: string[] } = {},
) => (await Promise.all(uiDirs.map((uiDir) => add_auth_to_ui(uiDir, appData)))).flat();

export { add_auth_ui_dependencies, add_auth_to_ui, add_auth_to_all_uis, has_auth_ui, ui_has_auth };
