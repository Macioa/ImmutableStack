/**
 * Builds the GCP Terraform for a release: Cloud SQL, Cloud Run services and their env.
 *
 * @module generators/release/terraform/tf_gcp
 * @example
 * ```ts
 * import { tf_gcp } from "@/generators/release/terraform/tf_gcp";
 * const tf = tf_gcp(appData, release, "prod__web");
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { CONTAINER_PORT, runnable, databases } from "@/generators/init_docker/docker_names";
import {
  SECRET_VARIABLES,
  INFISICAL_PROVIDER,
  infisical,
  dbPasswords,
  hasEndpoint,
  releaseEnv,
  queueVariables,
  cloudName,
  header,
  timeSeriesComment,
} from "./tf_common";
import { releaseQueues, functionWorkers, type ReleaseQueue } from "./tf_queues";
import { gcpQueues, serviceAccountName } from "./tf_gcp_queue";
import type { Release } from "../gen_release_dockerfile";

const dbHost = (db: Component) => `google_sql_database_instance.${db.app}.private_ip_address`;

// Cloud SQL has pgvector; TimescaleDB is not offered, so time series databases need another server
const database = (env: string) => (db: Component) =>
  `${timeSeriesComment("gcp", db)}resource "google_sql_database_instance" "${db.app}" {
  name                = "${cloudName(env, db.app)}"
  database_version    = "POSTGRES_17"
  deletion_protection = true
  depends_on          = [google_service_networking_connection.sql]
  settings {
    tier = "db-f1-micro"
    # A private address on the VPC only: the services reach it through Direct VPC egress
    ip_configuration {
      ipv4_enabled    = false
      private_network = data.google_compute_network.app.id
    }
  }
}

resource "google_sql_database" "${db.app}" {
  name     = "${db.app}"
  instance = google_sql_database_instance.${db.app}.name
}

resource "google_sql_user" "${db.app}" {
  name     = "postgres"
  instance = google_sql_database_instance.${db.app}.name
  password = local.db_passwords["${db.app}"]
}`;

const envBlocks = (pairs: [string, string][]) =>
  pairs
    .map(
      ([name, value]) =>
        `      env {\n        name  = "${name}"\n        value = ${value}\n      }`,
    )
    .join("\n");

// Only components serving HTTP take requests from outside the project
const ingress = (appData: AppData, component: Component) =>
  hasEndpoint(appData, component) ? "" : `\n  ingress  = "INGRESS_TRAFFIC_INTERNAL_ONLY"`;

// Its own service account when it publishes to an off-server queue
const serviceAccount = (component: Component, queues: ReleaseQueue[]) =>
  queues.some(({ publishers }) => publishers.includes(component))
    ? `\n    service_account = google_service_account.${serviceAccountName(component)}.email`
    : "";

// Workers and queues run without requests, so every service keeps one instance up
const service =
  (appData: AppData, { env, components }: Release, queues: ReleaseQueue[]) =>
  (component: Component) =>
    `resource "google_cloud_run_v2_service" "${component.name}" {
  name     = "${cloudName(env, appData.AppNameSnake, component.name)}"
  location = var.region${ingress(appData, component)}
  template {${serviceAccount(component, queues)}
    scaling {
      min_instance_count = 1
    }
    containers {
      image = "\${local.registry}/${component.name}:\${var.image_tag}"
      ports {
        container_port = ${CONTAINER_PORT}
      }
${envBlocks(releaseEnv(appData, components, component, dbHost))}
    }
    vpc_access {
      network_interfaces {
        network    = var.network
        subnetwork = var.subnetwork
      }
      egress = "PRIVATE_RANGES_ONLY"
    }
  }
}`;

// Cloud SQL's private addresses come from a range peered into the VPC
const privateSql = (env: string, app: string) => `resource "google_compute_global_address" "sql" {
  name          = "${cloudName(env, app, "sql")}"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 16
  network       = data.google_compute_network.app.id
}

resource "google_service_networking_connection" "sql" {
  network                 = data.google_compute_network.app.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.sql.name]
}`;

// Off-server workers run as scale-to-zero services of their own
const services = (appData: AppData, release: Release, queues: ReleaseQueue[]) => {
  const workers = functionWorkers(queues);
  return runnable(release.components)
    .filter((c) => !workers.includes(c))
    .map(service(appData, release, queues));
};

const tf_gcp = (appData: AppData, release: Release, name: string) => {
  const queues = releaseQueues(appData, release, "gcp"),
    dbs = databases(release.components);
  return `${header("gcp", name)}
terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
${INFISICAL_PROVIDER}
  }
}

# Empty: the project of the gcloud credentials (data.google_client_config)
variable "project" {
  type    = string
  default = null
}

variable "region" {
  type    = string
  default = "us-central1"
}

# The VPC the services and Cloud SQL share
variable "network" {
  type    = string
  default = "default"
}

variable "subnetwork" {
  type    = string
  default = "default"
}

${SECRET_VARIABLES}
${queues.length ? `\n${queueVariables(queues)}\n` : ""}
${infisical(release.env)}

provider "google" {
  project = var.project
  region  = var.region
}

data "google_client_config" "current" {}

locals {
  project = var.project != null ? var.project : data.google_client_config.current.project
}

${dbPasswords(appData, release.components)}

resource "google_artifact_registry_repository" "images" {
  repository_id = "${cloudName(release.env, appData.AppNameSnake)}"
  location      = var.region
  format        = "DOCKER"
}

locals {
  registry = "\${var.region}-docker.pkg.dev/\${local.project}/\${google_artifact_registry_repository.images.repository_id}"
}

data "google_compute_network" "app" {
  name = var.network
}

${[...(dbs.length ? [privateSql(release.env, appData.AppNameSnake)] : []), ...dbs.map(database(release.env)), ...services(appData, release, queues), gcpQueues(appData, release, queues, dbHost)].filter(Boolean).join("\n\n")}
`;
};

export { tf_gcp };
