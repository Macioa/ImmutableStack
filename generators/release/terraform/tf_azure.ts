/**
 * Builds the Azure Terraform for a release: Postgres flexible servers, containers and their env, and
 * the Service Bus queues whose workers run on Container Apps.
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
import { containerPort, databases } from "@/generators/init_docker/docker_names";
import {
  INFISICAL_PROVIDER,
  ingressVariable,
  SECRET_VARIABLES,
  cloudName,
  dbPasswords,
  dbSettings,
  header,
  infisical,
  savedSettings,
  secretKey,
  type DbAccess,
  type Setting,
} from "./tf_common";
import { containerApp } from "./tf_azure_app";
import { azureQueues, connectionSetting } from "./tf_azure_queue";
import { queueSettings, releaseQueues, serverComponents } from "./tf_queues";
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

const ingress = (component: Component) => `  ingress {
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
  }`;

const app = (appData: AppData, release: Release, settings: Setting[]) => (component: Component) =>
  containerApp(appData, release, component, {
    settings,
    scaling: "    min_replicas = 1",
    ingress: ingress(component),
  });

const tf_azure = (appData: AppData, release: Release, name: string) => {
  const dbs = databases(release.components),
    queues = releaseQueues(appData, release, "azure"),
    settings = [
      ...dbs.flatMap(dbSettings(appData, DB_ACCESS)),
      ...queueSettings(appData, release, queues, "azure"),
      ...connectionSetting(queues),
    ],
    apps = serverComponents(release, queues).map(app(appData, release, settings));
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

${ingressVariable(release)}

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

${[secretKey(appData, release), ...dbs.map(database(release.env)), savedSettings(appData, release, settings), ...apps, azureQueues(appData, release, queues, settings)].filter(Boolean).join("\n\n")}
`;
};

export { tf_azure };
