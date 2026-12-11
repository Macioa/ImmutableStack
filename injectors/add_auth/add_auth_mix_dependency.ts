/**
 * Adds the auth, email and browser test deps to the core and web mix files, then formats them.
 *
 * @module injectors/add_auth/add_auth_mix_dependency
 * @example
 * ```ts
 * import { add_auth_mix_dependency } from "@/injectors/add_auth/add_auth_mix_dependency";
 * add_auth_mix_dependency(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { ApiAppData } from "@/generators/add_api";
import { readFileSync, writeFileSync } from "fs";
import { execute } from "@/runners";
import { format } from "@/utils/format";

/**
 * Browser tests drive passkeys through Chromium's virtual authenticator
 * ithibati too, without only: (imm_dep_manager declares it for every env): the passkey browser test imports Ithibati.Testing.Passkeys
 */
const BROWSER_TEST_DEPS = `{:phoenix_test_playwright, "~> 0.19.0", only: :test, runtime: false},
      {:ithibati, "~> 0.11"},
      {:websockex, "~> 0.4", only: :test}`;

const DEPS_LIST_TOP_KEPT_AFTER_DEP_MANAGER_MOVES_PACKAGES = /(defp deps do\s*\n\s*\[)/;

const SETUP_WITH_ITHIBATI_INSTALL_STATE_AND_RULES_CHECK = `setup: ["deps.get"],\n      "ithibati.check": ["compile", "ithibati.doctor", "credo --checks Ithibati"],`;

/** Adds the web app's browser-test deps so the one deps.get below fetches them too */
const add_web_test_deps = (webMix: string) => {
  const content = readFileSync(webMix, "utf8");
  if (content.includes(":phoenix_test_playwright")) return [];
  writeFileSync(
    webMix,
    content.replace(
      DEPS_LIST_TOP_KEPT_AFTER_DEP_MANAGER_MOVES_PACKAGES,
      `$1\n      ${BROWSER_TEST_DEPS},`,
    ),
    "utf8",
  );
  return [webMix];
};

/** Email: Swoosh plus Req (its API client) on the core app, which owns the Mailer */
const EMAIL_DEPS = `{:swoosh, "~> 1.30"},
      {:req, "~> 0.7"},`;

const add_core_email_deps = (coreMix: string) => {
  const content = readFileSync(coreMix, "utf8");
  if (content.includes("{:swoosh")) return [];
  writeFileSync(
    coreMix,
    content.replace(/(defp deps do\s*\[\s*\n)/, `$1      ${EMAIL_DEPS}\n`),
    "utf8",
  );
  return [coreMix];
};

/** Writes the api mix.exs, adds the web and core deps, then fetches and formats */
const write_auth_deps = async (
  file: string,
  content: string,
  { LibDir, WebDir, UmbrellaDir }: Pick<ApiAppData, "LibDir" | "WebDir" | "UmbrellaDir">,
) => {
  const _written = writeFileSync(file, content, "utf8"),
    webFiles = add_web_test_deps(join(WebDir || "", "mix.exs")),
    coreFiles = add_core_email_deps(join(LibDir, "mix.exs")),
    _deps = await execute({ command: "mix deps.get", dir: UmbrellaDir }, "add_auth_mix_dependency"),
    _formatted = await format(file);

  return [file, ...webFiles, ...coreFiles];
};

const add_auth_mix_dependency = async ({
  LibDir,
  AppDir,
  WebDir,
  AppNameSnake,
  ApiNameSnake,
  UmbrellaDir,
}: ApiAppData) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    file = join(AppDir || "", `${apiAppName}/mix.exs`),
    corsPlugRegex = /{:cors_plug,\s*"[^"]*"},/;
  let content = readFileSync(file, "utf8");

  if (content.includes("{:pbkdf2_elixir")) {
    return [];
  }

  if (!corsPlugRegex.test(content)) {
    throw new Error("Failed to locate cors_plug dependency block while adding pbkdf2_elixir");
  }

  content = content
    .replace(
      corsPlugRegex,
      `{:pbkdf2_elixir, "~> 3.0"},\n      {:ithibati, "~> 0.11"},
      {:nimble_totp, "~> 1.0"},\n      {:credo, "~> 1.7", only: [:dev, :test], runtime: false},\n      {:cors_plug, "~> 3.0"},`,
    )
    .replace(/setup: \["deps.get"\],/, SETUP_WITH_ITHIBATI_INSTALL_STATE_AND_RULES_CHECK);

  return write_auth_deps(file, content, { LibDir, WebDir, UmbrellaDir });
};

export { add_auth_mix_dependency };
