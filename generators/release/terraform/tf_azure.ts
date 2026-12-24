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
  INFISICAL_PROVIDER,
  INGRESS_VARIABLE,
  SECRET_VARIABLES,
  cloudName,
  dbPasswords,
  dbSettings,
  dependsOn,
  header,
  infisical,
  releaseEnv,
  savedSettings,
  savedSettingsFirst,
  secretKey,
  type DbAccess,
  type Setting,
} from "./tf_common";
import { envBlocks } from "./hcl";
import type { Release } from "../gen_release_dockerfile";

/** Azure's certificates are publicly signed: the image's own list of authorities has them */
const DB_ACCESS: DbAccess = {
  host: (db) => `azurerm_postgresql_flexible_server.${db.app}.fqdn`,
  tls: () => [],
};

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
  administrator_password = local.db_passwords["${db.app}"]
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

const app = (appData: AppData, release: Release, settings: Setting[]) => (component: Component) =>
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
${envBlocks(releaseEnv(appData, release, component, settings))}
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
  }${dependsOn(savedSettingsFirst(release, settings))}
}`;

const tf_azure = (appData: AppData, release: Release, name: string) => {
  const dbs = databases(release.components),
    settings = dbs.flatMap(dbSettings(appData, DB_ACCESS)),
    apps = runnable(release.components).map(app(appData, release, settings));
  return `${header("azure", name)}
terraform {
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
${INFISICAL_PROVIDER}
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

${SECRET_VARIABLES}

${infisical(release.env)}

${dbPasswords(appData, release.components)}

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

${[secretKey(appData, release), ...dbs.map(database(release.env)), savedSettings(appData, release, settings), ...apps].filter(Boolean).join("\n\n")}
`;
};

export { tf_azure };
