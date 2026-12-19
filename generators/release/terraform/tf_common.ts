/**
 * Shared Terraform pieces for every cloud: common variables, names, app env and the file header.
 *
 * @module generators/release/terraform/tf_common
 * @example
 * ```ts
 * import { header } from "@/generators/release/terraform/tf_common";
 * const top = header("gcp", "prod__web");
 * ```
 */
import { createHash } from "crypto";
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { attributes } from "./hcl";
import type { FunctionQueue } from "@/readers/get_process_on";
import {
  CONTAINER_PORT,
  dbEnvPrefix,
  portEnvs,
  databases,
} from "@/generators/init_docker/docker_names";

type Cloud = "gcp" | "aws" | "azure";
const CLOUDS: Cloud[] = ["gcp", "aws", "azure"];

// Terraform input for every provider; the provider files add their own
const COMMON_VARIABLES = `variable "image_tag" {
  type    = string
  default = "latest"
}

variable "db_password" {
  type      = string
  sensitive = true
}`;

// Who may reach the apps: no default, so a release never opens them to the whole internet by accident
const INGRESS_VARIABLE = `variable "ingress_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to reach the app containers, e.g. a load balancer's subnet"
}`;

/**
 * The addresses each cloud's own proxy connects from, all unreachable from the internet. Neither cloud
 * documents them as such: Cloud Run's is link-local; Container Apps' are its subnet and reserved ranges.
 * AWS has no proxy until a load balancer is added.
 */
const TRUSTED_PROXIES: Record<Cloud, string[]> = {
  aws: [],
  gcp: ["169.254.0.0/16"],
  azure: ["10.0.0.0/23", "100.100.0.0/17", "100.100.128.0/18", "100.100.192.0/19"],
};

const SPOOFING_WARNING = `# !! SECURITY WARNING: IP SPOOFING !!
# The app believes client_ip_header from any trusted_proxies (<App>.Plugs.ClientIp). List only your own
# proxies, and only a header they overwrite or append to: otherwise anyone can fake their IP and get
# past the sign-in lockout, rate limiters and IP bans. Keep the containers reachable only through them.`;

const clientIpVariables = (cloud: Cloud) => `${SPOOFING_WARNING}
variable "trusted_proxies" {
  type        = list(string)
  description = "CIDR blocks of the proxies in front of the app. Empty: client IPs are the connections' own"
  default     = [${TRUSTED_PROXIES[cloud].map((range) => `"${range}"`).join(", ")}]
}

variable "client_ip_header" {
  type    = string
  default = "x-forwarded-for"
}

variable "client_ip_ranges" {
  type        = list(string)
  description = "Private ranges users connect from (a VPN or peered network). Without them those users can fake their IP"
  default     = []
}`;

const CLIENT_IP_ENV: [string, string][] = [
  ["TRUSTED_PROXIES", `join(",", var.trusted_proxies)`],
  ["CLIENT_IP_HEADER", "var.client_ip_header"],
  ["CLIENT_IP_RANGES", `join(",", var.client_ip_ranges)`],
];

// prod-my-app-auth-db: cloud names take dashes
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
) => {
  const full = cloudName(env, AppNameSnake, ...components.map(({ name }) => name)),
    hash = createHash("sha256").update(full).digest("hex").slice(0, 6);
  return full.length <= MAX_RELEASE_NAME
    ? full
    : `${full.slice(0, MAX_RELEASE_NAME - 7).replace(/-+$/, "")}-${hash}`;
};

// A component's settings as [name, HCL expression]: each repo pointed at its own managed database
const appEnv = (
  appData: AppData,
  components: Component[],
  component: Component,
  dbHost: (db: Component) => string,
): [string, string][] => [
  ["DATABASE_USER", `"postgres"`],
  ["DATABASE_PASSWORD", "var.db_password"],
  ...CLIENT_IP_ENV,
  ...portEnvs(component).map((env): [string, string] => [env, `"${CONTAINER_PORT}"`]),
  ...databases(components).map((db): [string, string] => [
    `${dbEnvPrefix(appData, db)}_DATABASE_HOST`,
    dbHost(db),
  ]),
];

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

/**
 * Looks secrets up only when a project id is set. The provider logs in with
 * INFISICAL_UNIVERSAL_AUTH_CLIENT_ID / _CLIENT_SECRET from the env, so nothing secret is on disk.
 */
const infisical = (env: string) => `variable "infisical_host" {
  type    = string
  default = "https://app.infisical.com"
}

# Empty: no Infisical lookup, passwords come from TF_VAR_db_password or are generated
variable "infisical_project_id" {
  type    = string
  default = ""
}

variable "infisical_env" {
  type    = string
  default = "${env}"
}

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

/** The env vars ImmReleaseManager.Db reads for one database */
const dbEnv =
  (appData: AppData, dbHost: (db: Component) => string) =>
  (db: Component): [string, string][] => {
    const prefix = dbEnvPrefix(appData, db);
    return [
      [`${prefix}_DATABASE_HOST`, dbHost(db)],
      [`${prefix}_DATABASE_NAME`, `"${db.app}"`],
      [`${prefix}_DATABASE_PASSWORD`, `local.db_passwords["${db.app}"]`],
      [`${prefix}_DATABASE_SSL`, `"true"`],
    ];
  };

/** PORT and the client IP settings only for components that serve HTTP */
const releaseEnv = (
  appData: AppData,
  components: Component[],
  component: Component,
  dbHost: (db: Component) => string,
): [string, string][] => [
  ["DATABASE_USER", `"postgres"`],
  ...(hasEndpoint(appData, component) ? portEnvs(component) : []).map((env): [string, string] => [
    env,
    `"${CONTAINER_PORT}"`,
  ]),
  ...(hasEndpoint(appData, component) ? CLIENT_IP_ENV : []),
  ...databases(components).flatMap(dbEnv(appData, dbHost)),
];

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

// Cloud SQL and RDS have no TimescaleDB: a time series database there needs another server
const NO_TIME_SERIES: Cloud[] = ["gcp", "aws"];
const timeSeriesUnsupported = (cloud: Cloud | undefined, components: Component[]) =>
  cloud && NO_TIME_SERIES.includes(cloud)
    ? databases(components).filter(({ aspects }) => aspects.includes("time_series"))
    : [];

const timeSeriesWarning = (cloud: Cloud, db: Component) =>
  `${db.app} uses time series, but ${cloud.toUpperCase()}'s managed Postgres has no TimescaleDB: its migration will fail. ` +
  `Point ${db.app} at a server with TimescaleDB (Timescale Cloud, or the pg_time_series image on a VM).`;

// The warning above the database's resource, for the reader of the .tf
const timeSeriesComment = (cloud: Cloud, db: Component) =>
  db.aspects.includes("time_series") ? `# WARNING: ${timeSeriesWarning(cloud, db)}\n` : "";

const header = (
  cloud: Cloud,
  release: string,
) => `# ${release} on ${cloud.toUpperCase()}: written once by immutable -release, never overwritten.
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
  releaseEnv,
  queueVariables,
  COMMON_VARIABLES,
  INGRESS_VARIABLE,
  clientIpVariables,
  cloudName,
  releaseResource,
  appEnv,
  header,
  timeSeriesUnsupported,
  timeSeriesWarning,
  timeSeriesComment,
};
export type { Cloud };
