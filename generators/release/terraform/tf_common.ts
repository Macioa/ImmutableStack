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
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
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
}

variable "secret_key_base" {
  type      = string
  sensitive = true
}`;

// Who may reach the apps: no default, so a release never opens them to the whole internet by accident
const INGRESS_VARIABLE = `variable "ingress_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to reach the app containers, e.g. a load balancer's subnet"
}`;

// prod-my-app-auth-db: cloud names take dashes
const cloudName = (...parts: string[]) => parts.join("-").replace(/_/g, "-");

// A component's settings as [name, HCL expression]: each repo pointed at its own managed database
const appEnv = (
  appData: AppData,
  components: Component[],
  component: Component,
  dbHost: (db: Component) => string,
): [string, string][] => [
  ["SECRET_KEY_BASE", "var.secret_key_base"],
  ["DATABASE_USER", `"postgres"`],
  ["DATABASE_PASSWORD", "var.db_password"],
  ...portEnvs(component).map((env): [string, string] => [env, `"${CONTAINER_PORT}"`]),
  ...databases(components).map((db): [string, string] => [
    `${dbEnvPrefix(appData, db)}_DATABASE_HOST`,
    dbHost(db),
  ]),
];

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
  COMMON_VARIABLES,
  INGRESS_VARIABLE,
  cloudName,
  appEnv,
  header,
  timeSeriesUnsupported,
  timeSeriesWarning,
  timeSeriesComment,
};
export type { Cloud };
