/**
 * Azure Terraform for queues whose workers run on Container Apps (process_on: :container_app): the
 * Service Bus namespace and its queues, the access rules, and each worker's app, which has no way in
 * and runs only while its queue has messages.
 *
 * Service Bus keeps dead letters itself, in each queue's own dead-letter queue.
 *
 * @module generators/release/terraform/tf_azure_queue
 * @example
 * ```ts
 * import { azureQueues } from "@/generators/release/terraform/tf_azure_queue";
 * const tf = azureQueues(appData, release, releaseQueues(appData, release, "azure"), settings);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { cloudName, type Setting } from "./tf_common";
import { hclName } from "./hcl";
import { containerApp } from "./tf_azure_app";
import { functionWorkers, queueOfWorker, type ReleaseQueue } from "./tf_queues";
import type { Release } from "../gen_release_dockerfile";

/** Azure takes 50 characters: these, a dash and a hash of six */
const MAX_NAMESPACE_NAME = 43;

const ownsQueue = (queues: ReleaseQueue[]) => queues.some(({ owned }) => owned);

/** A release that only works the queue looks everything up */
const source = (queues: ReleaseQueue[]) => (ownsQueue(queues) ? "" : "data.");

const connectionString = (queues: ReleaseQueue[], rule: string) =>
  `${source(queues)}azurerm_servicebus_namespace_authorization_rule.${rule}.primary_connection_string`;

/** What imm_queue reaches Service Bus with */
const connectionSetting = (queues: ReleaseQueue[]): Setting[] =>
  queues.length ? [["SERVICE_BUS_CONNECTION_STRING", connectionString(queues, "app")]] : [];

const namespaceName = ({ AppNameSnake }: AppData, { env }: Release) =>
  `${cloudName(env, AppNameSnake).slice(0, MAX_NAMESPACE_NAME).replace(/-+$/, "")}-\${substr(sha1(var.subscription_id), 0, 6)}`;

const createdNamespace = (
  name: string,
) => `# The name is one of a kind in all of Azure, so it ends in a hash of the subscription
resource "azurerm_servicebus_namespace" "queues" {
  name                = "${name}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "Standard"
}

resource "azurerm_servicebus_namespace_authorization_rule" "app" {
  name         = "app"
  namespace_id = azurerm_servicebus_namespace.queues.id
  listen       = true
  send         = true
}

# Counting messages takes the manage right. Only the scale rules hold it, never a container
resource "azurerm_servicebus_namespace_authorization_rule" "scale" {
  name         = "scale"
  namespace_id = azurerm_servicebus_namespace.queues.id
  listen       = true
  send         = true
  manage       = true
}`;

const foundNamespace = (name: string) => `# Made by the release that holds the queue
data "azurerm_servicebus_namespace" "queues" {
  name                = "${name}"
  resource_group_name = azurerm_resource_group.app.name
}

data "azurerm_servicebus_namespace_authorization_rule" "app" {
  name         = "app"
  namespace_id = data.azurerm_servicebus_namespace.queues.id
}

data "azurerm_servicebus_namespace_authorization_rule" "scale" {
  name         = "scale"
  namespace_id = data.azurerm_servicebus_namespace.queues.id
}`;

const queue = ({
  id,
  cloudId,
  ordered,
}: ReleaseQueue) => `# Named as imm_queue finds it. After its last delivery a message moves to the queue's dead letters
resource "azurerm_servicebus_queue" "${hclName(id)}" {
  name               = "${cloudId}"
  namespace_id       = azurerm_servicebus_namespace.queues.id
  lock_duration      = "PT5M"
  max_delivery_count = 5
  requires_session   = ${ordered}
}`;

const variables = ({ name }: Component) => `# 0: ${name} runs only while its queue has messages
variable "${name}_min_replicas" {
  type    = number
  default = 0
}

# Copies of ${name} at most. Each works up to the queue's max_concurrency messages at once
variable "${name}_max_replicas" {
  type    = number
  default = 1
}`;

const scaling = (
  queues: ReleaseQueue[],
  { name }: Component,
  { cloudId, maxConcurrency }: ReleaseQueue,
) =>
  `    min_replicas = var.${name}_min_replicas
    max_replicas = var.${name}_max_replicas
    custom_scale_rule {
      name             = "messages"
      custom_rule_type = "azure-servicebus"
      metadata = {
        namespace    = ${source(queues)}azurerm_servicebus_namespace.queues.name
        queueName    = "${cloudId}"
        messageCount = "${maxConcurrency}"
      }
      authentication {
        secret_name       = "scale-connection"
        trigger_parameter = "connection"
      }
    }`;

const workerApp =
  (appData: AppData, release: Release, queues: ReleaseQueue[], settings: Setting[]) =>
  (worker: Component) =>
    `${variables(worker)}

${containerApp(appData, release, worker, {
  settings,
  scaling: scaling(queues, worker, queueOfWorker(queues, worker)),
  secrets: `  secret {
    name  = "scale-connection"
    value = ${connectionString(queues, "scale")}
  }`,
})}`;

/** Everything the release needs for its off-server queues; "" when it has none */
const azureQueues = (
  appData: AppData,
  release: Release,
  queues: ReleaseQueue[],
  settings: Setting[],
) => {
  const namespace = ownsQueue(queues) ? createdNamespace : foundNamespace;
  return queues.length
    ? [
        namespace(namespaceName(appData, release)),
        ...queues.filter(({ owned }) => owned).map(queue),
        ...functionWorkers(queues).map(workerApp(appData, release, queues, settings)),
      ].join("\n\n")
    : "";
};

export { azureQueues, connectionSetting };
