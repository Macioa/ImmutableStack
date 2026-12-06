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
import { COMMON_VARIABLES, cloudName, appEnv, header, timeSeriesComment } from "./tf_common";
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
  password = var.db_password
}`;

const envBlocks = (pairs: [string, string][]) =>
  pairs
    .map(
      ([name, value]) =>
        `      env {\n        name  = "${name}"\n        value = ${value}\n      }`,
    )
    .join("\n");

// Workers and queues run without requests, so every service keeps one instance up
const service =
  (appData: AppData, { env, components }: Release) =>
  (component: Component) =>
    `resource "google_cloud_run_v2_service" "${component.name}" {
  name     = "${cloudName(env, appData.AppNameSnake, component.name)}"
  location = var.region
  template {
    scaling {
      min_instance_count = 1
    }
    containers {
      image = "\${local.registry}/${component.name}:\${var.image_tag}"
      ports {
        container_port = ${CONTAINER_PORT}
      }
${envBlocks(appEnv(appData, components, component, dbHost))}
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

const tf_gcp = (appData: AppData, release: Release, name: string) => `${header("gcp", name)}
terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "project" {
  type = string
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

${COMMON_VARIABLES}

provider "google" {
  project = var.project
  region  = var.region
}

resource "google_artifact_registry_repository" "images" {
  repository_id = "${cloudName(release.env, appData.AppNameSnake)}"
  location      = var.region
  format        = "DOCKER"
}

locals {
  registry = "\${var.region}-docker.pkg.dev/\${var.project}/\${google_artifact_registry_repository.images.repository_id}"
}

data "google_compute_network" "app" {
  name = var.network
}

${[...(databases(release.components).length ? [privateSql(release.env, appData.AppNameSnake)] : []), ...databases(release.components).map(database(release.env)), ...runnable(release.components).map(service(appData, release))].join("\n\n")}
`;

export { tf_gcp };
