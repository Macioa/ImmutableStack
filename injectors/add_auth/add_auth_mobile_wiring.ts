/**
 * Wires auth into a mobile app: a React Native sign in panel on the shared User slice, the app entry and the API env.
 *
 * @module injectors/add_auth/add_auth_mobile_wiring
 * @example
 * ```ts
 * import { add_auth_mobile_sign_in, add_auth_mobile_app, add_auth_mobile_env } from "@/injectors/add_auth/add_auth_mobile_wiring";
 * add_auth_mobile_sign_in(mobileDir);
 * add_auth_mobile_app(mobileDir);
 * add_auth_mobile_env(mobileDir, { ApiPort: 4001 });
 * ```
 */
import { join } from "@/utils/path";
import { inject_once, InjectType } from "..";
import { generateFile } from "@/generators/index";

/**
 * antd's UserMenu is web only: a mobile app signs in through this React Native panel,
 * on the same shared User slice and requests as the UIs
 */
const signInTsx = () => `/**
 * Mobile sign-in panel: signs in, registers and signs out through the shared auth requests.
 *
 * @module components/SignIn
 * @example
 * \`\`\`tsx
 * import { SignIn } from "./components/SignIn";
 * <SignIn />;
 * \`\`\`
 */
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { loginUser, logoutUser, registerUser } from "@requests/User";
import { selectUserdata } from "@state/User";
import type { GenericAppState } from "@state/User";
import { themeColors } from "@theme/themes";

const Button = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable style={styles.button} onPress={onPress}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>
);

/** Signs in, registers and signs out against the auth app (EXPO_PUBLIC_AUTH_URL) */
const SignIn = () => {
  const dispatch = useDispatch(),
    user = useSelector((state: GenericAppState) => selectUserdata(state)),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    submit = (request: typeof loginUser) => () =>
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

// Colors from the shared theme, the same values as the web tokens
const colors = themeColors();

const styles = StyleSheet.create({
  form: { width: "100%", gap: 8 },
  input: { borderWidth: 1, borderColor: colors.lineStrong, color: colors.strong, borderRadius: 8, padding: 10, fontSize: 16 },
  button: { backgroundColor: colors.accent, borderRadius: 8, padding: 12, alignItems: "center" },
  buttonText: { color: colors.onAccent, fontWeight: "600" },
  text: { fontSize: 16, color: colors.text },
  error: { color: colors.danger },
});

export { SignIn };
`;

const add_auth_mobile_sign_in = (dir: string) =>
  generateFile(
    { dir: join(dir, "src", "components"), filename: "SignIn.tsx", content: signInTsx() },
    "add_auth_mobile_sign_in",
  );

/** The Account panel under Status on the app's main screen */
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

/** The shared requests read VITE_UI_AUTH_URL; Metro inlines it from EXPO_PUBLIC_AUTH_URL */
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

export { add_auth_mobile_sign_in, add_auth_mobile_app, add_auth_mobile_env };
