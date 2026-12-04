import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { CONTAINER_PORT, dbEnvPrefix, portEnvs, databases } from "@/generators/init_docker/docker_names";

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

// prod-my-app-auth-db: cloud names take dashes
const cloudName = (...parts: string[]) => parts.join("-").replace(/_/g, "-");

// A component's settings as [name, HCL expression]: each repo pointed at its own managed database
const appEnv = (appData: AppData, components: Component[], component: Component, dbHost: (db: Component) => string): [string, string][] => [
  ["SECRET_KEY_BASE", "var.secret_key_base"],
  ["DATABASE_USER", `"postgres"`],
  ["DATABASE_PASSWORD", "var.db_password"],
  ...portEnvs(component).map((env): [string, string] => [env, `"${CONTAINER_PORT}"`]),
  ...databases(components).map((db): [string, string] => [`${dbEnvPrefix(appData, db)}_DATABASE_HOST`, dbHost(db)]),
];

const header = (cloud: Cloud, release: string) => `# ${release} on ${cloud.toUpperCase()}: written once by immutable -release, never overwritten.
# Images: build each target of ${release}.dockerfile and push it as <component>:\${var.image_tag}.
# Each database component is its own managed Postgres server, as in compose.cluster.yaml.
`;

export { CLOUDS, COMMON_VARIABLES, cloudName, appEnv, header };
export type { Cloud };
