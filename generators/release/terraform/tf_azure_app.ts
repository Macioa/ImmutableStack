/**
 * One Azure container app, as web apps and queue workers share it: the registry login, the image and
 * its settings. What differs is passed in: how many copies run, more secrets, and a way in.
 *
 * @module generators/release/terraform/tf_azure_app
 * @example
 * ```ts
 * import { containerApp } from "@/generators/release/terraform/tf_azure_app";
 * const tf = containerApp(appData, release, component, { settings, scaling: "    min_replicas = 1" });
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { cloudName, dependsOn, releaseEnv, savedSettingsFirst, type Setting } from "./tf_common";
import { envBlocks } from "./hcl";
import type { Release } from "../gen_release_dockerfile";

type AppOptions = {
  settings: Setting[];
  /** lines of the template block */
  scaling: string;
  /** more secret blocks, for Azure and not for the container */
  secrets?: string;
  /** an ingress block; without one nothing can call the app */
  ingress?: string;
};

const containerApp = (
  appData: AppData,
  release: Release,
  component: Component,
  { settings, scaling, secrets = "", ingress = "" }: AppOptions,
) => `resource "azurerm_container_app" "${component.name}" {
  name                         = "${cloudName(release.env, component.name)}"
  container_app_environment_id = azurerm_container_app_environment.app.id
  resource_group_name          = azurerm_resource_group.app.name
  revision_mode                = "Single"
  secret {
    name  = "registry-password"
    value = azurerm_container_registry.app.admin_password
  }${secrets && `\n${secrets}`}
  registry {
    server               = azurerm_container_registry.app.login_server
    username             = azurerm_container_registry.app.admin_username
    password_secret_name = "registry-password"
  }
  template {
${scaling}
    container {
      name   = "${cloudName(component.name)}"
      image  = "\${azurerm_container_registry.app.login_server}/${component.name}:\${var.image_tag}"
      cpu    = 0.5
      memory = "1Gi"
${envBlocks(releaseEnv(appData, release, component, settings))}
    }
  }${ingress && `\n${ingress}`}${dependsOn(savedSettingsFirst(release, settings))}
}`;

export { containerApp };
