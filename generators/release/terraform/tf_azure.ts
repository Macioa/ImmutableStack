/**
 * Builds the Azure Terraform for a release: Postgres flexible servers, containers and their env.
 *
 * Flexible Server allows pgvector and TimescaleDB once they are on its extension list.
 *
 * @module generators/release/terraform/tf_azure
 * @example
 * ```ts
 * import { tf_azure } from "@/generators/release/terraform/tf_azure";
 * const tf = tf_azure(appData, release, "prod__web");
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { containerPort, runnable, databases } from "@/generators/init_docker/docker_names";
import {
  COMMON_VARIABLES,
  INGRESS_VARIABLE,
  cloudName,
  dbSettings,
  header,
  infisicalVariables,
  isProd,
  releaseEnv,
} from "./tf_common";
import { attributes, envBlocks } from "./hcl";
import type { Release } from "../gen_release_dockerfile";

const dbHost = (db: Component) => `azurerm_postgresql_flexible_server.${db.app}.fqdn`;

const ALLOWED_EXTENSION_NAMES: Record<string, string> = {
  vector: "VECTOR",
  time_series: "TIMESCALEDB",
};

const extensions = (db: Component) =>
  db.aspects.length
    ? `

resource "azurerm_postgresql_flexible_server_configuration" "${db.app}_extensions" {
  name      = "azure.extensions"
  server_id = azurerm_postgresql_flexible_server.${db.app}.id
  value     = "${db.aspects.map((a) => ALLOWED_EXTENSION_NAMES[a]).join(",")}"
}${
        db.aspects.includes("time_series")
          ? `

resource "azurerm_postgresql_flexible_server_configuration" "${db.app}_preload" {
  name      = "shared_preload_libraries"
  server_id = azurerm_postgresql_flexible_server.${db.app}.id
  value     = "timescaledb"
}`
          : ""
      }`
    : "";

const database = (env: string) => (db: Component) =>
  `resource "azurerm_postgresql_flexible_server" "${db.app}" {
  name                   = "${cloudName(env, db.app)}"
  resource_group_name    = azurerm_resource_group.app.name
  location               = azurerm_resource_group.app.location
  version                = "16"
  sku_name               = "B_Standard_B1ms"
  storage_mb             = 32768
  administrator_login    = "postgres"
  administrator_password = var.db_password
  # Reached only from the VNet the apps run in: no public endpoint, no firewall rules
  delegated_subnet_id           = azurerm_subnet.db.id
  private_dns_zone_id           = azurerm_private_dns_zone.db.id
  public_network_access_enabled = false
  depends_on                    = [azurerm_private_dns_zone_virtual_network_link.db]
}

resource "azurerm_postgresql_flexible_server_database" "${db.app}" {
  name      = "${db.app}"
  server_id = azurerm_postgresql_flexible_server.${db.app}.id
}${extensions(db)}`;

const app = (appData: AppData, release: Release) => (component: Component) =>
  `resource "azurerm_container_app" "${component.name}" {
  name                         = "${cloudName(release.env, component.name)}"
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
${envBlocks(releaseEnv(appData, release, component, { dbHost }))}
    }
  }
  ingress {
    external_enabled = true
    target_port      = ${containerPort(component)}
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

/** This file has no Infisical provider, so in prod these are copied into the project by hand */
const dbSettingsOutput = (appData: AppData, { env, components }: Release) => {
  const settings = databases(components)
    .flatMap(dbSettings(appData, dbHost))
    .filter(([name]) => !name.endsWith("_PASSWORD"));
  return isProd(env) && settings.length
    ? `# Prod containers read only Infisical: add these to its ${env} environment, with DATABASE_PASSWORD
# set to TF_VAR_db_password, then restart them
output "infisical_secrets_to_add" {
  value = {
${attributes(settings, 4)}
  }
}`
    : "";
};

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

${infisicalVariables(release.env)}

locals {
  db_passwords = { ${databases(release.components)
    .map(({ app: name }) => `"${name}" = var.db_password`)
    .join(", ")} }
}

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

# The apps and the databases share one VNet: databases take private addresses only
resource "azurerm_virtual_network" "app" {
  name                = "${cloudName(release.env, appData.AppNameSnake)}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  address_space       = ["10.0.0.0/16"]
}

resource "azurerm_subnet" "apps" {
  name                 = "apps"
  resource_group_name  = azurerm_resource_group.app.name
  virtual_network_name = azurerm_virtual_network.app.name
  address_prefixes     = ["10.0.0.0/23"]
}

resource "azurerm_subnet" "db" {
  name                 = "db"
  resource_group_name  = azurerm_resource_group.app.name
  virtual_network_name = azurerm_virtual_network.app.name
  address_prefixes     = ["10.0.2.0/24"]
  delegation {
    name = "postgres"
    service_delegation {
      name    = "Microsoft.DBforPostgreSQL/flexibleServers"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}

resource "azurerm_private_dns_zone" "db" {
  name                = "${cloudName(release.env, appData.AppNameSnake)}.postgres.database.azure.com"
  resource_group_name = azurerm_resource_group.app.name
}

resource "azurerm_private_dns_zone_virtual_network_link" "db" {
  name                  = "db"
  resource_group_name   = azurerm_resource_group.app.name
  private_dns_zone_name = azurerm_private_dns_zone.db.name
  virtual_network_id    = azurerm_virtual_network.app.id
}

resource "azurerm_container_app_environment" "app" {
  name                       = "${cloudName(release.env, appData.AppNameSnake)}"
  resource_group_name        = azurerm_resource_group.app.name
  location                   = azurerm_resource_group.app.location
  log_analytics_workspace_id = azurerm_log_analytics_workspace.app.id
  infrastructure_subnet_id   = azurerm_subnet.apps.id
}

${[...databases(release.components).map(database(release.env)), ...runnable(release.components).map(app(appData, release)), dbSettingsOutput(appData, release)].filter(Boolean).join("\n\n")}
`;

export { tf_azure };
