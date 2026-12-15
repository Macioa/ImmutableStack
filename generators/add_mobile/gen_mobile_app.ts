/**
 * Writes the files of an Expo mobile app: package.json, app.json, metro config and App.tsx with the shared providers.
 *
 * @module generators/add_mobile/gen_mobile_app
 * @example
 * ```ts
 * import { gen_mobile_app } from "@/generators/add_mobile/gen_mobile_app";
 * gen_mobile_app(appData, names);
 * ```
 */
import { generateFile, generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { join } from "@/utils/path";
import type { MobileNames } from "@/utils/mobile_names";
import { SHARED_TS_ALIASES, sharedTsPath, sharedTsSegments } from "@/utils/shared_typescript";
import { DEFAULT_THEME, THEME_NAMES } from "@/generators/gen_react/theme/gen_theme";

type MobileFile = [dir: string, filename: string, content: string];

// Scripts only, like a UI's: every package is in the centralized apps/package.json
const packageJson = ({ app }: MobileNames) =>
  JSON.stringify(
    {
      name: app,
      private: true,
      version: "1.0.0",
      main: "index.ts",
      scripts: {
        start: "expo start",
        android: "expo start --android",
        ios: "expo start --ios",
        web: "expo start --web",
        "export:web": "expo export --platform web",
        typecheck: "tsc --noEmit",
      },
    },
    null,
    2,
  ) + "\n";

const indexTs = () => `/**
 * The Expo entry point: registers App as the root component, the same in a native build and on the web.
 *
 * @module index
 * @example
 * \`\`\`sh
 * pnpm run start:mobile    # expo start, which loads index.ts
 * \`\`\`
 */
import { registerRootComponent } from "expo";
import App from "./src/App";

// AppRegistry.registerComponent('main', () => App), the same in a native build and on the web
registerRootComponent(App);
`;

const appJson = ({ app, appId }: MobileNames) =>
  JSON.stringify(
    {
      expo: {
        name: app,
        slug: app,
        version: "1.0.0",
        orientation: "portrait",
        icon: "./assets/icon.png",
        userInterfaceStyle: "light",
        ios: { supportsTablet: true, bundleIdentifier: appId },
        android: {
          package: appId,
          adaptiveIcon: {
            backgroundColor: "#E6F4FE",
            foregroundImage: "./assets/android-icon-foreground.png",
            backgroundImage: "./assets/android-icon-background.png",
            monochromeImage: "./assets/android-icon-monochrome.png",
          },
          predictiveBackGestureEnabled: false,
        },
        web: { bundler: "metro", favicon: "./assets/favicon.png" },
      },
    },
    null,
    2,
  ) + "\n";

// "my_app", "lib", "typescript": the shared lib/typescript folder as path.join arguments
const quotedTsSegments = (appData: AppData) =>
  sharedTsSegments(appData)
    .map((segment) => `"${segment}"`)
    .join(", ");

const metroConfig = (
  appData: AppData,
) => `// Metro sees the whole apps/ workspace: the shared lib/typescript code and the hoisted node_modules
const fs = require("fs");
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const appsDir = path.resolve(__dirname, "..");
const config = getDefaultConfig(__dirname);

config.watchFolders = [path.join(appsDir, ${quotedTsSegments(appData)}), path.join(appsDir, "node_modules")];
config.resolver.nodeModulesPaths = [path.join(__dirname, "node_modules"), path.join(appsDir, "node_modules")];
// One React for the app and the shared code, wherever a file sits
config.resolver.disableHierarchicalLookup = true;

// @theme/active -> the one theme EXPO_PUBLIC_UI_THEME names (THEME in config/config.exs); only it is bundled
const theme = process.env.EXPO_PUBLIC_UI_THEME || "${DEFAULT_THEME}";
const themeFile = path.join(appsDir, ${quotedTsSegments(appData)}, "theme", \`\${theme}.ts\`);
// A shared lib file with a .native sibling (components/Home.native.tsx) resolves to it on every platform,
// the web export included: Home.tsx is the web UIs' version
const sharedDir = path.join(appsDir, ${quotedTsSegments(appData)});
const nativeSibling = (file) => file.replace(/(\\.[jt]sx?)$/, ".native$1");
const preferNative = (resolved) => {
  const native = resolved.type === "sourceFile" && resolved.filePath.startsWith(sharedDir) && nativeSibling(resolved.filePath);
  return native && native !== resolved.filePath && fs.existsSync(native) ? { ...resolved, filePath: native } : resolved;
};
config.resolver.resolveRequest = (context, moduleName, platform) =>
  preferNative(context.resolveRequest(context, moduleName === "@theme/active" ? themeFile : moduleName, platform));

module.exports = config;
`;

const babelConfig =
  () => `// The shared lib/typescript code reads import.meta.env (Vite). Here it reads the EXPO_PUBLIC_ variables.
module.exports = (api) => {
  api.cache(true);
  return { presets: ["babel-preset-expo"], plugins: ["../babel_import_meta_env"] };
};
`;

// One copy in apps/ for every mobile app: the Vite names the shared code reads (requests, PhoenixSocketContext), from EXPO_PUBLIC_ variables
const babelImportMetaEnv = () => `/**
 * Babel plugin, shared by every mobile app, that defines import.meta.env with the Vite variable names the shared code reads,
 * filled from the EXPO_PUBLIC_ variables Metro inlines.
 *
 * @module babel_import_meta_env
 * @example
 * \`\`\`js
 * // babel.config.js
 * plugins: ["../babel_import_meta_env"]
 * \`\`\`
 */
// import.meta.env -> the Vite names the shared code reads, from EXPO_PUBLIC_ variables Metro inlines.
// Runs on Program enter, before babel-preset-expo rewrites import.meta.
const ENV = \`({
  VITE_UI_API_URL: process.env.EXPO_PUBLIC_API_URL,
  VITE_UI_SOCKET_URL: process.env.EXPO_PUBLIC_SOCKET_URL,
})\`;

// (import.meta as any).env: the cast and parentheses wrap import.meta
const unwrap = (node) => (["TSAsExpression", "TSNonNullExpression", "ParenthesizedExpression", "TypeCastExpression"].includes(node.type) ? unwrap(node.expression) : node);

const isImportMeta = (node) => node.type === "MetaProperty" && node.meta.name === "import" && node.property.name === "meta";
const isImportMetaEnv = ({ object, property }) => isImportMeta(unwrap(object)) && (property.name === "env" || property.value === "env");

module.exports = ({ template }) => ({
  visitor: {
    Program(program) {
      program.traverse({
        MemberExpression(path) {
          if (isImportMetaEnv(path.node)) path.replaceWith(template.expression.ast(ENV));
        },
      });
    },
  },
});
`;

const dotEnv =
  () => `# Read at bundle time. An Android emulator reaches the host at 10.0.2.2, a device at the host's LAN address.
EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api/
EXPO_PUBLIC_SOCKET_URL=ws://10.0.2.2:4000/socket
# Keep in step with THEME in config/config.exs: ${THEME_NAMES.join(", ")}
EXPO_PUBLIC_UI_THEME=${DEFAULT_THEME}
`;

// The same aliases as a UI's tsconfig.app.json, to the same shared lib/typescript folders
const tsconfig = (appData: AppData) =>
  JSON.stringify(
    {
      extends: "expo/tsconfig.base",
      compilerOptions: {
        strict: true,
        skipLibCheck: true,
        paths: Object.fromEntries([
          ["@theme/active", [`../${sharedTsPath(appData)}/theme/${DEFAULT_THEME}.ts`]],
          ...SHARED_TS_ALIASES.map((dir) => [
            `@${dir}/*`,
            [`../${sharedTsPath(appData)}/${dir}/*`],
          ]),
        ]),
        // Shared lib files with a .native sibling type-check as the version Metro bundles
        moduleSuffixes: [".native", ""],
      },
      include: ["**/*.ts", "**/*.tsx", "expo-env.d.ts"],
    },
    null,
    2,
  ) + "\n";

const gitignore = () => `node_modules/

# Expo
.expo/
dist/
web-build/
expo-env.d.ts

# Native folders: expo prebuild (or docker/components) writes them
/android
/ios

# Signing
*.jks
*.keystore
*.p8
*.p12
*.key
*.mobileprovision
*.pem

.metro-health-check*
.env*.local
*.tsbuildinfo
`;

const panelTsx = () => `/**
 * A feature panel built from React Native primitives, shared by every mobile app, so it renders on Android, iOS and the web.
 *
 * @module components/mobile/Panel
 * @example
 * \`\`\`tsx
 * import { Panel } from "@components/mobile/Panel";
 * <Panel title="Status">Connected</Panel>;
 * \`\`\`
 */
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors } from "@theme/active";

// A feature panel: React Native primitives, so it renders on Android, iOS and (react-native-web) the web
const Panel = ({ title, children }: { title: string; children?: ReactNode }) => (
  <View style={styles.panel}>
    <Text style={styles.title}>{title}</Text>
    {children}
  </View>
);

const styles = StyleSheet.create({
  panel: {
    width: "100%",
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 8,
  },
  title: { fontSize: 18, fontWeight: "700", color: colors.strong },
});

export { Panel };
`;

// The same providers as a UI's App.tsx: the shared socket and the app's own Redux store, around the shared Home
const appTsx = ({ AppNameCamel }: AppData, { app }: MobileNames) => `/**
 * The mobile app's root component: its own store and the shared socket around the shared main screen.
 *
 * @module ${app}/App
 * @example
 * \`\`\`tsx
 * import App from "./src/App";
 * registerRootComponent(App);
 * \`\`\`
 */
import { Provider } from "react-redux";
import { PhoenixSocketProvider } from "@utils/PhoenixSocketContext";
import { Home } from "@components/Home";
import { ${AppNameCamel}Store } from "./store";

const App = () => (
  <PhoenixSocketProvider>
    <Provider store={${AppNameCamel}Store}>
      <Home />
    </Provider>
  </PhoenixSocketProvider>
);

export default App;
`;

const homeNativeTsx = () => `/**
 * The main screen every mobile app shows: the feature panels, built from React Native primitives.
 * Metro picks this file over Home.tsx (preferNative in metro.config.js); web UIs get Home.tsx.
 *
 * @module components/Home.native
 * @example
 * \`\`\`tsx
 * import { Home } from "@components/Home";
 * <Provider store={store}><Home /></Provider>;
 * \`\`\`
 */
import { StatusBar } from "expo-status-bar";
import { SafeAreaView, ScrollView, StyleSheet, Text } from "react-native";
import { colors } from "@theme/active";
import { usePhoenixSocket } from "@utils/PhoenixSocketContext";
import { Panel } from "./mobile/Panel";

const Connection = () => {
  const { connected } = usePhoenixSocket();
  return <Text style={styles.text}>Socket: {connected ? "connected" : "offline"}</Text>;
};

// Feature panels go in the ScrollView
const Home = () => (
  <SafeAreaView style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Immutable Stack</Text>
      <Panel title="Status">
        <Connection />
      </Panel>
    </ScrollView>
    <StatusBar style={colors.dark ? "light" : "dark"} />
  </SafeAreaView>
);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 24, gap: 16, alignItems: "center" },
  heading: { fontSize: 28, fontWeight: "800", color: colors.accent },
  text: { fontSize: 16, color: colors.text },
});

export { Home };
`;

const mobileFiles = (appData: AppData, names: MobileNames): MobileFile[] => {
  const { dir } = names;
  return [
    [dir, "package.json", packageJson(names)],
    [dir, "index.ts", indexTs()],
    [dir, "app.json", appJson(names)],
    [dir, "metro.config.js", metroConfig(appData)],
    [dir, "babel.config.js", babelConfig()],
    [dir, ".env", dotEnv()],
    [dir, "tsconfig.json", tsconfig(appData)],
    [dir, ".gitignore", gitignore()],
    [join(dir, "src"), "App.tsx", appTsx(appData, names)],
  ];
};

// Shared by every mobile app: the Babel plugin in apps/, the main screen and its panel in lib/typescript, kept when there
const sharedMobileFiles = ({ AppDir, TypescriptDir }: AppData): MobileFile[] => [
  [AppDir, "babel_import_meta_env.js", babelImportMetaEnv()],
  [join(TypescriptDir, "components", "mobile"), "Panel.tsx", panelTsx()],
  [join(TypescriptDir, "components"), "Home.native.tsx", homeNativeTsx()],
];

// Every file of the app but its store (gen_store, as for a UI) and its assets (create-expo-app).
// They replace the template's own (index.ts, tsconfig.json, package.json, app.json): the name is new, so nothing else is lost
const gen_mobile_app = (appData: AppData, names: MobileNames) =>
  Promise.all([
    ...mobileFiles(appData, names).map(([dir, filename, content]) =>
      generateFile({ dir, filename, content }, "gen_mobile_app"),
    ),
    ...sharedMobileFiles(appData).map(([dir, filename, content]) =>
      generateFileOnce({ dir, filename, content }, "gen_mobile_app"),
    ),
  ]).then((files) => files.flat());

export { gen_mobile_app };
