/**
 * Shared Terraform pieces for every cloud: common variables, names, app env and the file header.
 *
 * Only a release made with -public opens its apps to the whole internet by default. Cloud names take dashes (prod-my-app-auth-db). Each repo is pointed at its own managed
 * database. Cloud SQL and RDS have no TimescaleDB, so a time series database there gets a warning
 * above its resource.
 *
 * @module generators/release/terraform/tf_common
 * @example
 * ```ts
 * import { header } from "@/generators/release/terraform/tf_common";
 * const top = header("gcp", "prod__web");
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { attributes } from "./hcl";
import type { FunctionQueue } from "@/readers/get_process_on";
import { shortName } from "@/utils/string";
import {
  CONTAINER_PORT,
  dbEnvPrefix,
  databases,
  runnable,
} from "@/generators/init_docker/docker_names";

type Cloud = "gcp" | "aws" | "azure";
const CLOUDS: Cloud[] = ["gcp", "aws", "azure"];

/** Everyone in a -public release; otherwise there is no default, so Terraform asks */
const ingressVariable = ({ isPublic }: { isPublic?: boolean }) => `variable "ingress_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to reach the app containers, e.g. a load balancer's subnet"${isPublic ? `\n  default     = ["0.0.0.0/0"]` : ""}
}`;

const cloudName = (...parts: string[]) => parts.join("-").replace(/_/g, "-");

/** IAM roles take 64 characters, suffixes included */
const MAX_RELEASE_NAME = 45;

/**
 * The name of what a whole release shares (cluster, roles, network). It holds the components, so two
 * releases of one env never claim the same name; past MAX_RELEASE_NAME it ends in a hash.
 */
const releaseResource = (
  { AppNameSnake }: AppData,
  { env, components }: { env: string; components: Component[] },
) =>
  shortName(cloudName(env, AppNameSnake, ...components.map(({ name }) => name)), MAX_RELEASE_NAME);

const SECRET_VARIABLES = `variable "image_tag" {
  type    = string
  default = "latest"
}

# Overrides every database's password: TF_VAR_db_password, e.g. from infisical run --env=<env> -- terraform apply
variable "db_password" {
  type      = string
  sensitive = true
  default   = null
}`;

const INFISICAL_PROVIDER = `    infisical = {
      source = "infisical/infisical"
    }
    random = {
      source = "hashicorp/random"
    }`;

const isProd = (env: string) => env === "prod";

/**
 * The login the containers read their settings with, a machine identity: in prod it is all they get.
 * Its secret comes from TF_VAR_infisical_client_secret, never from a file.
 */
const infisicalVariables = (env: string) => {
  const type = isProd(env) ? "type = string" : `type    = string\n  default = ""`;
  return `${isProd(env) ? "# The containers read every setting from this project" : "# Empty: no Infisical, for Terraform or for the containers"}
variable "infisical_project_id" {
  ${type}
}

variable "infisical_env" {
  type    = string
  default = "${env}"
}

variable "infisical_host" {
  type    = string
  default = "https://app.infisical.com"
}

# The containers' machine identity, with read access: TF_VAR_infisical_client_id and _secret
variable "infisical_client_id" {
  ${type}
}

variable "infisical_client_secret" {
  type      = string
  sensitive = true${isProd(env) ? "" : `\n  default   = ""`}
}`;
};

/**
 * Looks secrets up only when a project id is set. The provider logs in with
 * INFISICAL_UNIVERSAL_AUTH_CLIENT_ID / _CLIENT_SECRET from the env, so nothing secret is on disk.
 */
const infisical = (env: string) => `${infisicalVariables(env)}

provider "infisical" {
  host = var.infisical_host
  # The provider wants some login even when no project id is set and it is never called
  service_token = var.infisical_project_id == "" ? "unused" : null
}

data "infisical_secrets" "app" {
  count        = var.infisical_project_id == "" ? 0 : 1
  env_slug     = var.infisical_env
  workspace_id = var.infisical_project_id
  folder_path  = "/"
}`;

/** TF_VAR_db_password, then Infisical's <PREFIX>_DATABASE_PASSWORD, then a generated one */
const dbPassword =
  (appData: AppData) =>
  (db: Component): [string, string] => [
    db.app,
    `coalesce(var.db_password, try(local.secrets["${dbEnvPrefix(appData, db)}_DATABASE_PASSWORD"].value, null), random_password.${db.app}.result)`,
  ];

const randomPassword = (db: Component) => `resource "random_password" "${db.app}" {
  length  = 32
  special = false
}`;

const dbPasswords = (appData: AppData, components: Component[]) => {
  const dbs = databases(components);
  return `locals {
  secrets = try(data.infisical_secrets.app[0].secrets, {})
  db_passwords = {
${attributes(dbs.map(dbPassword(appData)), 4)}
  }
}${dbs.map((db) => `\n\n${randomPassword(db)}`).join("")}`;
};

/** A UI, or an Elixir app with a router (AppData.WebApiDirs) */
const hasEndpoint = ({ WebApiDirs = [] }: AppData, { kind, app }: Component) =>
  kind === "ui" || WebApiDirs.some((dir) => dir.replace(/\\/g, "/").endsWith(`/${app}`));

/** The release's components that can be called */
const endpointsOf = (appData: AppData, { components }: { components: Component[] }) =>
  runnable(components).filter((component) => hasEndpoint(appData, component));

/** A setting the containers read, and its value as an HCL expression */
type Setting = [string, string];

/** How a cloud's database is reached */
type DbAccess = {
  host: (db: Component) => string;
  /** the certificate settings its server needs, named without the database's prefix */
  tls: (db: Component) => Setting[];
};

/** The settings ImmReleaseManager.Db reads for one database */
const dbSettings =
  (appData: AppData, { host, tls }: DbAccess) =>
  (db: Component): Setting[] => {
    const prefix = dbEnvPrefix(appData, db);
    return [
      [`${prefix}_DATABASE_HOST`, host(db)],
      [`${prefix}_DATABASE_NAME`, `"${db.app}"`],
      [`${prefix}_DATABASE_USER`, `"postgres"`],
      [`${prefix}_DATABASE_PASSWORD`, `local.db_passwords["${db.app}"]`],
      [`${prefix}_DATABASE_SSL`, `"true"`],
      ...tls(db).map(([name, value]): Setting => [`${prefix}_DATABASE_${name}`, value]),
    ];
  };

/** An Elixir app with a router, which signs its cookies and tokens */
const hasSecretKey = (appData: AppData, component: Component) =>
  component.kind !== "ui" && hasEndpoint(appData, component);

/** Infisical's SECRET_KEY_BASE, else a generated one; in prod only Infisical's */
const secretKeySetting = (
  appData: AppData,
  { env }: { env: string },
  component: Component,
): Setting[] =>
  isProd(env) || !hasSecretKey(appData, component)
    ? []
    : [
        [
          "SECRET_KEY_BASE",
          `try(local.secrets["SECRET_KEY_BASE"].value, random_password.secret_key_base.result)`,
        ],
      ];

const secretKey = (
  appData: AppData,
  { env, components }: { env: string; components: Component[] },
) =>
  !isProd(env) && components.some((component) => hasSecretKey(appData, component))
    ? `# SECRET_KEY_BASE, when Infisical has none
resource "random_password" "secret_key_base" {
  length  = 64
  special = false
}`
    : "";

/** What <App>.Settings needs to choose its rules and log in to Infisical */
const bootstrapEnv = (env: string): Setting[] => [
  ["APP_ENV", `"${env}"`],
  ["INFISICAL_PROJECT_ID", "var.infisical_project_id"],
  ["INFISICAL_ENV", "var.infisical_env"],
  ["INFISICAL_SITE_URL", "var.infisical_host"],
  ["INFISICAL_CLIENT_ID", "var.infisical_client_id"],
  ["INFISICAL_CLIENT_SECRET", "var.infisical_client_secret"],
];

/**
 * A UI's Node server gets its port; an app the Infisical login and, but in prod, the settings
 * Terraform knows: its databases, its queues and a secret key
 */
const releaseEnv = (
  appData: AppData,
  release: { env: string; components: Component[] },
  component: Component,
  settings: Setting[],
): Setting[] => {
  const { env } = release;
  switch (true) {
    case component.kind === "ui":
      return [["PORT", `"${CONTAINER_PORT}"`]];
    case isProd(env):
      return bootstrapEnv(env);
    default:
      return [...bootstrapEnv(env), ...secretKeySetting(appData, release, component), ...settings];
  }
};

/** Prod containers ignore env vars, so Terraform puts what it knows in Infisical */
const savesSettings = ({ env }: { env: string }, settings: Setting[]) =>
  isProd(env) && settings.length > 0;

/** In a folder of the release's own. A secret of the same name in the project's root wins over these */
const savedSettings = (
  appData: AppData,
  release: { env: string; components: Component[] },
  settings: Setting[],
) =>
  savesSettings(release, settings)
    ? `# How the containers reach the databases and queues. Terraform's Infisical login needs write access
# here; a secret of the same name in the project's root wins over these
resource "infisical_secret_folder" "release" {
  name             = "${releaseResource(appData, release)}"
  environment_slug = var.infisical_env
  project_id       = var.infisical_project_id
  folder_path      = "/"
}

locals {
  release_settings = {
${attributes(settings, 4)}
  }
}

resource "infisical_secret" "release" {
  for_each     = toset([${settings.map(([name]) => `"${name}"`).join(", ")}])
  name         = each.key
  value        = local.release_settings[each.key]
  env_slug     = var.infisical_env
  workspace_id = var.infisical_project_id
  folder_path  = "/\${infisical_secret_folder.release.name}"
}`
    : "";

/** A container starts once the settings it reads are in Infisical */
const savedSettingsFirst = (release: { env: string }, settings: Setting[]) =>
  savesSettings(release, settings) ? ["infisical_secret.release"] : [];

/** A depends_on line at an indent, or nothing to wait for */
const dependsOn = (resources: string[], indent: number = 2) =>
  resources.length ? `\n${" ".repeat(indent)}depends_on = [${resources.join(", ")}]` : "";

/** Defaults the developer changes here or in the release's .auto.tfvars */
const queueVariables = (queues: (FunctionQueue & { workers: Component[] })[]) =>
  queues.length
    ? [
        `# Messages per function call
variable "batch_size" {
  type    = number
  default = 1
}`,
        ...queues.flatMap(({ maxConcurrency, workers }) =>
          workers.map(
            ({ name }) => `# Concurrent ${name} calls at most (the queue's max_concurrency)
variable "${name}_max_concurrency" {
  type    = number
  default = ${maxConcurrency}
}`,
          ),
        ),
      ].join("\n\n")
    : "";

const CLOUDS_WITHOUT_TIMESCALE: Cloud[] = ["gcp", "aws"];
const timeSeriesUnsupported = (cloud: Cloud | undefined, components: Component[]) =>
  cloud && CLOUDS_WITHOUT_TIMESCALE.includes(cloud)
    ? databases(components).filter(({ aspects }) => aspects.includes("time_series"))
    : [];

const timeSeriesWarning = (cloud: Cloud, db: Component) =>
  `${db.app} uses time series, but ${cloud.toUpperCase()}'s managed Postgres has no TimescaleDB: its migration will fail. ` +
  `Point ${db.app} at a server with TimescaleDB (Timescale Cloud, or the pg_time_series image on a VM).`;

const timeSeriesComment = (cloud: Cloud, db: Component) =>
  db.aspects.includes("time_series") ? `# WARNING: ${timeSeriesWarning(cloud, db)}\n` : "";

const header = (
  cloud: Cloud,
  release: string,
) => `# ${release} on ${cloud.toUpperCase()}: written once by immutable -release; only -force overwrites it.
# Images: build each target of ${release}.dockerfile and push it as <component>:\${var.image_tag}.
# Each database component is its own managed Postgres server, as in compose.isolated.yaml.
`;

export {
  CLOUDS,
  SECRET_VARIABLES,
  INFISICAL_PROVIDER,
  infisical,
  dbPasswords,
  hasEndpoint,
  endpointsOf,
  releaseEnv,
  secretKey,
  savedSettings,
  savedSettingsFirst,
  dependsOn,
  isProd,
  dbSettings,
  queueVariables,
  ingressVariable,
  cloudName,
  releaseResource,
  header,
  timeSeriesUnsupported,
  timeSeriesWarning,
  timeSeriesComment,
};
export type { Cloud, DbAccess, Setting };
