import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { CONTAINER_PORT, runnable, databases } from "@/generators/init_docker/docker_names";
import { COMMON_VARIABLES, cloudName, appEnv, header, timeSeriesComment } from "./tf_common";
import type { Release } from "../gen_release_dockerfile";

const dbHost = (db: Component) => `google_sql_database_instance.${db.app}.public_ip_address`;

// Cloud SQL has pgvector; TimescaleDB is not offered, so time series databases need another server
const database = (env: string) => (db: Component) => `${timeSeriesComment("gcp", db)}resource "google_sql_database_instance" "${db.app}" {
  name                = "${cloudName(env, db.app)}"
  database_version    = "POSTGRES_17"
  deletion_protection = true
  settings {
    tier = "db-f1-micro"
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
  pairs.map(([name, value]) => `      env {\n        name  = "${name}"\n        value = ${value}\n      }`).join("\n");

// Workers and queues run without requests, so every service keeps one instance up
const service = (appData: AppData, { env, components }: Release) => (component: Component) => `resource "google_cloud_run_v2_service" "${component.name}" {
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
  }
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

${[...databases(release.components).map(database(release.env)), ...runnable(release.components).map(service(appData, release))].join("\n\n")}
`;

export { tf_gcp };
