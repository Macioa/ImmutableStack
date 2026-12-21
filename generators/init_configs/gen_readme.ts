/**
 * Writes the umbrella project's README.md. Its Structure and Repositories sections list the lib
 * and every release component (readers/get_components), and sync_readme rewrites them whenever a
 * command adds an app. Each app links to its own repository when the gitDom setting is set.
 *
 * @module generators/init_configs/gen_readme
 * @example
 * ```ts
 * import { gen_readme, sync_readme } from "@/generators/init_configs/gen_readme";
 * await gen_readme(appData);
 * await sync_readme(appData); // after add_api, add_db...
 * ```
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { AppData } from "../../readers/get_app_data";
import { Component, get_components } from "../../readers/get_components";
import { generateFile } from "../index";
import { getSetting } from "../../utils/settings";
import { join } from "../../utils/path";

const START = "<!-- immutable:apps -->";
const END = "<!-- /immutable:apps -->";

/** What an app is, from its component kind and the suffix of its name */
const describe = ({ kind, name }: Component) => {
  switch (kind) {
    case "db":
      return "Database (Ecto repo and migrations)";
    case "ui":
      return "React/TypeScript frontend";
    case "mobile":
      return "Expo mobile app";
  }
  if (name.endsWith("_queue")) return "Queue";
  if (name.endsWith("_worker")) return "Worker";
  return name === "auth" ? "Auth API (accounts, sessions, OAuth)" : "Phoenix API";
};

/** The repository of an app: the lib is <app>_lib, every other app is named after its folder (utils/git) */
const repoName = (app: string, { AppNameSnake }: AppData) =>
  app === AppNameSnake ? `${AppNameSnake}_lib` : app;

/**
 * gitDom is "github.com/my_org" or a full URL; unset (settings may hold "false"), an app has no
 * repository link
 */
const repoUrl = (gitDom: unknown, repo: string) =>
  typeof gitDom === "string" && /^(https?:\/\/)?[\w-]+(\.[\w-]+)+\//.test(gitDom)
    ? `${/^https?:\/\//.test(gitDom) ? "" : "https://"}${gitDom.replace(/\/$/, "")}/${repo}`
    : "";

/** The keys a prod build needs from Infisical's prod environment: auth adds its own once added */
const prodSecrets = (appData: AppData) => {
  const auth = get_components(appData).some(({ name }) => name === "auth"),
    base = [["SECRET_KEY_BASE", "`mix phx.gen.secret`", "Signs and encrypts Phoenix sessions"]],
    authKeys = [
      ["API_TOKEN_SIGNING_SEED", "`mix phx.gen.secret 32`", "Signs API access tokens"],
      [
        "OAUTH_TOKEN_KEY",
        "`openssl rand -base64 32`",
        "Encrypts stored OAuth tokens; replacing it makes them unreadable",
      ],
    ],
    keys = auth ? [...base, ...authKeys] : base;

  return keys.map(([key, how, what]) => `| \`${key}\` | ${how} | ${what} |`).join("\n");
};

const appsBlock = async (appData: AppData) => {
  const { AppNameSnake } = appData,
    gitDom = await getSetting("gitDom"),
    apps = [
      { app: AppNameSnake, about: "Domain Lib (Elixir + TS)" },
      ...get_components(appData).map((c) => ({ app: c.app, about: describe(c) })),
    ],
    line = ({ app, about }: { app: string; about: string }) => {
      const repo = repoName(app, appData),
        url = repoUrl(gitDom, repo);
      return `| \`apps/${app}/\` | ${about} | ${url ? `[${repo}](${url})` : `\`${repo}\``} |`;
    },
    umbrella = repoUrl(gitDom, `${AppNameSnake}_umbrella`);

  return `${START}
## Structure

| App | What it is | Repository |
|---|---|---|
${apps.map(line).join("\n")}

## Repositories

The umbrella holds each app as its own repository: ${umbrella ? `[${AppNameSnake}_umbrella](${umbrella})` : `\`${AppNameSnake}_umbrella\``}.${umbrella ? "" : "\nSet a git domain (`immutable -settings gitDom: github.com/my_org`) to link them."}

## Prod secrets

A prod build pulls these from the Infisical project's \`prod\` environment and refuses to start
without them. Set \`INFISICAL_CLIENT_ID\`, \`INFISICAL_CLIENT_SECRET\`, \`INFISICAL_PROJECT_ID\` and,
for a self-hosted or local Infisical, \`INFISICAL_API_URL\` in \`docker/.env\`. No values are written
here: generate each one for prod.

| Key | Generate with | Used for |
|---|---|---|
${prodSecrets(appData)}
${END}`;
};

const gen_readme = async (appData: AppData) => {
  const { UmbrellaDir, AppNameCamel } = appData,
    filename = "README.md",
    dir = UmbrellaDir || "",
    content = `# ${AppNameCamel}.Umbrella

Phoenix umbrella application with React frontend.

${await appsBlock(appData)}

## Development

\`\`\`bash
mix setup
mix phx.server
\`\`\`

Visit [localhost:4000](http://localhost:4000)

## Formatting

\`\`\`bash
mix format
\`\`\`

## Database

\`\`\`bash
mix ecto.migrate
mix ecto.gen.migration create_table_name
\`\`\`

## Docker

\`\`\`bash
docker-compose up
\`\`\`

---

*Generated with [ImmutableStack](https://www.immutablestack.com)*`;

  return generateFile({ filename, dir, content }, "gen_readme");
};

/** Rewrites the Structure and Repositories block for the apps the project has now */
const sync_readme = async (appData: AppData) => {
  const file = join(appData.UmbrellaDir || "", "README.md"),
    readme = existsSync(file) ? readFileSync(file, "utf8") : "",
    start = readme.indexOf(START),
    end = readme.indexOf(END);
  if (start < 0 || end < 0) return null;
  writeFileSync(
    file,
    readme.slice(0, start) + (await appsBlock(appData)) + readme.slice(end + END.length),
  );
  return file;
};

export { gen_readme, sync_readme };
