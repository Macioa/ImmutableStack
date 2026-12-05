import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

// Mobile (Expo) apps sit beside the UIs in apps/: a folder whose app.json holds an expo config
const find_mobile_dirs = ({ AppDir }: Pick<AppData, "AppDir">) =>
  existsSync(AppDir)
    ? readdirSync(AppDir)
        .map((name) => join(AppDir, name))
        .filter(
          (dir) =>
            existsSync(join(dir, "app.json")) &&
            readFileSync(join(dir, "app.json"), "utf8").includes('"expo"'),
        )
    : [];

const is_mobile_dir = (dir: string) => existsSync(join(dir, "app.json"));

// Applies the injections only once, so wiring an app twice changes nothing
const inject_once = (file: string, marker: string, injections: Injection[], caller: string) =>
  readFileSync(file, "utf8").includes(marker)
    ? Promise.resolve([file])
    : inject_file({ file, injections }, caller);

// antd's UserMenu is web only: a mobile app signs in through this React Native panel,
// on the same shared User slice and requests as the UIs
const signInTsx = () => `import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { loginUser, logoutUser, registerUser } from "@requests/User";
import { selectUserdata } from "@state/User";
import type { GenericAppState } from "@state/User";

const Button = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable style={styles.button} onPress={onPress}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>
);

// Sign in, register and sign out against the auth app (EXPO_PUBLIC_AUTH_URL)
const SignIn = () => {
  const dispatch = useDispatch();
  const user = useSelector((state: GenericAppState) => selectUserdata(state));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const submit = (request: typeof loginUser) => () =>
    request({ email, password }, dispatch).then(() => setError(""), () => setError("Could not sign in"));

  if (user?.email)
    return (
      <View style={styles.form}>
        <Text style={styles.text}>Signed in as {user.email}</Text>
        <Button label="Sign out" onPress={() => logoutUser(dispatch)} />
      </View>
    );

  return (
    <View style={styles.form}>
      <TextInput style={styles.input} placeholder="Email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
      <TextInput style={styles.input} placeholder="Password" secureTextEntry value={password} onChangeText={setPassword} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button label="Sign in" onPress={submit(loginUser)} />
      <Button label="Register" onPress={submit(registerUser)} />
    </View>
  );
};

const styles = StyleSheet.create({
  form: { width: "100%", gap: 8 },
  input: { borderWidth: 1, borderColor: "#c9c8c4", borderRadius: 8, padding: 10, fontSize: 16 },
  button: { backgroundColor: "#1b1b1f", borderRadius: 8, padding: 12, alignItems: "center" },
  buttonText: { color: "#ffffff", fontWeight: "600" },
  text: { fontSize: 16, color: "#3a3a40" },
  error: { color: "#b3261e" },
});

export { SignIn };
`;

const add_auth_mobile_sign_in = (dir: string) =>
  generateFile(
    { dir: join(dir, "src", "components"), filename: "SignIn.tsx", content: signInTsx() },
    "add_auth_mobile_sign_in",
  );

// The Account panel under Status on the app's main screen
const add_auth_mobile_app = (dir: string) =>
  inject_once(
    join(dir, "src/App.tsx"),
    "<SignIn",
    [
      [
        InjectType.AFTER,
        /import \{ Panel \} from "\.\/components\/Panel";/,
        `\nimport { SignIn } from "./components/SignIn";`,
      ],
      [
        InjectType.AFTER,
        /<Connection \/>\s*<\/Panel>/,
        `\n          <Panel title="Account">\n            <SignIn />\n          </Panel>`,
      ],
    ],
    "add_auth_mobile_app",
  );

// The shared requests read VITE_UI_AUTH_URL; Metro inlines it from EXPO_PUBLIC_AUTH_URL
const add_auth_mobile_env = (dir: string, { ApiPort = 4001 }: { ApiPort?: number }) =>
  Promise.all([
    inject_once(
      join(dir, "babel_import_meta_env.js"),
      "VITE_UI_AUTH_URL",
      [
        [
          InjectType.AFTER,
          /VITE_UI_SOCKET_URL: process\.env\.EXPO_PUBLIC_SOCKET_URL,/,
          `\n  VITE_UI_AUTH_URL: process.env.EXPO_PUBLIC_AUTH_URL,`,
        ],
      ],
      "add_auth_mobile_env",
    ),
    inject_once(
      join(dir, ".env"),
      "EXPO_PUBLIC_AUTH_URL",
      [
        [
          InjectType.AFTER,
          /EXPO_PUBLIC_SOCKET_URL=.*/,
          `\nEXPO_PUBLIC_AUTH_URL=http://10.0.2.2:${ApiPort}/`,
        ],
      ],
      "add_auth_mobile_env",
    ),
  ]);

export {
  find_mobile_dirs,
  is_mobile_dir,
  add_auth_mobile_sign_in,
  add_auth_mobile_app,
  add_auth_mobile_env,
};
