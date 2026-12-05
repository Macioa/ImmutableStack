import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { CONTAINER_PORT, runnable, databases } from "@/generators/init_docker/docker_names";
import { COMMON_VARIABLES, INGRESS_VARIABLE, cloudName, appEnv, header } from "./tf_common";
import type { Release } from "../gen_release_dockerfile";

const dbHost = (db: Component) => `azurerm_postgresql_flexible_server.${db.app}.fqdn`;

// Flexible Server allows pgvector (VECTOR) and TimescaleDB once they are on its extension list
const EXTENSIONS: Record<string, string> = { vector: "VECTOR", time_series: "TIMESCALEDB" };

const extensions = (db: Component) =>
  db.aspects.length
    ? `

resource "azurerm_postgresql_flexible_server_configuration" "${db.app}_extensions" {
  name      = "azure.extensions"
  server_id = azurerm_postgresql_flexible_server.${db.app}.id
  value     = "${db.aspects.map((a) => EXTENSIONS[a]).join(",")}"
}${db.aspects.includes("time_series") ? `

resource "azurerm_postgresql_flexible_server_configuration" "${db.app}_preload" {
  name      = "shared_preload_libraries"
  server_id = azurerm_postgresql_flexible_server.${db.app}.id
  value     = "timescaledb"
}` : ""}`
    : "";

const database = (env: string) => (db: Component) => `resource "azurerm_postgresql_flexible_server" "${db.app}" {
  name                   = "${cloudName(env, db.app)}"
  resource_group_name    = azurerm_resource_group.app.name
  location               = azurerm_resource_group.app.location
  version                = "16"
  sku_name               = "B_Standard_B1ms"
  storage_mb             = 32768
  administrator_login    = "postgres"
  administrator_password = var.db_password
}

resource "azurerm_postgresql_flexible_server_database" "${db.app}" {
  name      = "${db.app}"
  server_id = azurerm_postgresql_flexible_server.${db.app}.id
}

resource "azurerm_postgresql_flexible_server_firewall_rule" "${db.app}" {
  name             = "azure-services"
  server_id        = azurerm_postgresql_flexible_server.${db.app}.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "0.0.0.0"
}${extensions(db)}`;

const envBlocks = (pairs: [string, string][]) =>
  pairs.map(([name, value]) => `      env {\n        name  = "${name}"\n        value = ${value}\n      }`).join("\n");

const app = (appData: AppData, { env, components }: Release) => (component: Component) => `resource "azurerm_container_app" "${component.name}" {
  name                         = "${cloudName(env, component.name)}"
  container_app_environment_id = azurerm_container_app_environment.app.id
  resource_group_name          = azurerm_resource_group.app.name
  revision_mode                = "Single"
  secret {
    name  = "registry-password"
    value = azurerm_container_registry.app.admin_password
  }
  registry {
    server               = azurerm_container_registry.app.login_server
    username             = azurerm_container_registry.app.admin_username
    password_secret_name = "registry-password"
  }
  template {
    min_replicas = 1
    container {
      name   = "${cloudName(component.name)}"
      image  = "\${azurerm_container_registry.app.login_server}/${component.name}:\${var.image_tag}"
      cpu    = 0.5
      memory = "1Gi"
${envBlocks(appEnv(appData, components, component, dbHost))}
    }
  }
  ingress {
    external_enabled = true
    target_port      = ${CONTAINER_PORT}
    dynamic "ip_security_restriction" {
      for_each = var.ingress_cidrs
      content {
        name             = "allow-\${ip_security_restriction.key}"
        action           = "Allow"
        ip_address_range = ip_security_restriction.value
      }
    }
    traffic_weight {
      percentage      = 100
      latest_revision = true
    }
  }
}`;

const tf_azure = (appData: AppData, release: Release, name: string) => `${header("azure", name)}
terraform {
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

variable "subscription_id" {
  type = string
}

variable "location" {
  type    = string
  default = "eastus"
}

${INGRESS_VARIABLE}

${COMMON_VARIABLES}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}

resource "azurerm_resource_group" "app" {
  name     = "${cloudName(release.env, appData.AppNameSnake)}"
  location = var.location
}

resource "azurerm_container_registry" "app" {
  name                = "${`${release.env}${appData.AppNameSnake}`.replace(/[^a-z0-9]/g, "")}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "Basic"
  admin_enabled       = true
}

resource "azurerm_log_analytics_workspace" "app" {
  name                = "${cloudName(release.env, appData.AppNameSnake)}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "PerGB2018"
}

resource "azurerm_container_app_environment" "app" {
  name                       = "${cloudName(release.env, appData.AppNameSnake)}"
  resource_group_name        = azurerm_resource_group.app.name
  location                   = azurerm_resource_group.app.location
  log_analytics_workspace_id = azurerm_log_analytics_workspace.app.id
}

${[...databases(release.components).map(database(release.env)), ...runnable(release.components).map(app(appData, release))].join("\n\n")}
`;

export { tf_azure };
