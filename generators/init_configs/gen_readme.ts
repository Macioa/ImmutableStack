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
import { AUTH_PROD_SECRETS } from "../add_auth/prod_secrets";
import { join } from "../../utils/path";

const START = "<!-- immutable:apps -->";
const END = "<!-- /immutable:apps -->";

const isAuth = ({ name }: Pick<Component, "name">) => name === "auth";

/** One Markdown table row */
const tableRow = (cells: string[]) => `| ${cells.join(" | ")} |`;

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
  return isAuth({ name }) ? "Auth API (accounts, sessions, OAuth)" : "Phoenix API";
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

/** The secrets prod needs from Infisical's prod environment: auth adds its own once added */
const prodSecrets = (appData: AppData) => {
  const base = [
      {
        key: "SECRET_KEY_BASE",
        generate: "`mix phx.gen.secret`",
        purpose: "Signs and encrypts Phoenix sessions",
      },
    ],
    keys = get_components(appData).some(isAuth) ? [...base, ...AUTH_PROD_SECRETS] : base;

  return keys
    .map(({ key, generate, purpose }) => tableRow([`\`${key}\``, generate, purpose]))
    .join("\n");
};

const appsBlock = async (appData: AppData) => {
  const { AppNameSnake, AppNameCamel } = appData,
    gitDom = await getSetting("gitDom"),
    apps = [
      { app: AppNameSnake, about: "Domain Lib (Elixir + TS)" },
      ...get_components(appData).map((c) => ({ app: c.app, about: describe(c) })),
    ],
    line = ({ app, about }: { app: string; about: string }) => {
      const repo = repoName(app, appData),
        url = repoUrl(gitDom, repo);
      return tableRow([`\`apps/${app}/\``, about, url ? `[${repo}](${url})` : `\`${repo}\``]);
    },
    umbrella = repoUrl(gitDom, `${AppNameSnake}_umbrella`);

  return `${START}
## Structure

| App | What it is | Repository |
|---|---|---|
${apps.map(line).join("\n")}

## Repositories

The umbrella holds each app as its own repository: ${umbrella ? `[${AppNameSnake}_umbrella](${umbrella})` : `\`${AppNameSnake}_umbrella\``}.${umbrella ? "" : "\nSet a git domain (`immutable -settings gitDom: github.com/my_org`) to link them."}

## Settings

\`${AppNameCamel}.Settings\` loads every setting and secret as the app starts, into memory only. Nothing is
compiled in, so a changed value needs a restart, not a rebuild, and any new name works at once.

| \`APP_ENV\` | Read from | Without Infisical |
|---|---|---|
| \`prod\` | Infisical only | The app exits with status 1 |
| anything else (default \`local\`) | Infisical, then env vars, then \`.env\` and \`config/<env>/\` files; the last one wins | A warning |

Dev logs in to Infisical with \`mix infisical.pull\`. Every other env gets the login as env vars:
\`INFISICAL_PROJECT_ID\`, \`INFISICAL_ENV\`, \`INFISICAL_CLIENT_ID\` and \`INFISICAL_CLIENT_SECRET\` (or
\`INFISICAL_TOKEN\`), and \`INFISICAL_SITE_URL\` for a self-hosted Infisical. For Docker put them in
\`docker/.env.local\`, which git ignores; \`docker/.env\` is committed.

## Prod secrets

With \`APP_ENV=prod\` env vars are ignored, so all of these come from the Infisical project's \`prod\`
environment, where every component reads the same values. No values are written here: generate each
one for prod.

| Key | Generate with | Used for |
|---|---|---|
${prodSecrets(appData)}
| \`<NAME>_DATABASE_HOST\`, \`_USER\`, \`_PASSWORD\`, \`_SSL\` | The database server, or \`immutable -release\`'s AWS and GCP Terraform, which writes them | Reaching each database; \`DATABASE_<OPTION>\` is shared by all |
| \`ASSET_BUCKET\`, \`AWS_REGION\` | A private S3 bucket and its region | Files kept by \`${AppNameCamel}.AssetStream\`. Unset, they stay on each server's own disk |
| \`CORS_ORIGINS\` | The UIs' origins, comma-separated | Browser requests from those origins |
| \`CLUSTER_HOSTS\` | The nodes, comma-separated | Clustering, when there is more than one node |
| \`<UI>_URL\` | Each UI's public address | Redirects to a UI on its own server |
| \`TRUSTED_PROXIES\`, \`CLIENT_IP_HEADER\` | The load balancer's addresses and header | Real client IPs: no platform is detected in prod |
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
