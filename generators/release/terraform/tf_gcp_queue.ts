/**
 * GCP Terraform for queues whose workers run on Cloud Run (process_on: :cloud_run): the Pub/Sub topic
 * and its dead-letter topic, each worker's scale-to-zero Cloud Run service with its service account,
 * the push subscription that calls it, the API enables, and the publish and consume grants.
 *
 * @module generators/release/terraform/tf_gcp_queue
 * @example
 * ```ts
 * import { gcpQueues, serviceAccountName } from "@/generators/release/terraform/tf_gcp_queue";
 * const tf = gcpQueues(appData, release, releaseQueues(appData, release, "gcp"), settings);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { CONTAINER_PORT } from "@/generators/init_docker/docker_names";
import { toUpperCamel } from "@/utils/string";
import { cloudName, releaseEnv, savedSettingsFirst, type Setting } from "./tf_common";
import { envBlocks, hclName } from "./hcl";
import { functionWorkers, queueOfWorker, type ReleaseQueue } from "./tf_queues";
import type { Release } from "../gen_release_dockerfile";

const APIS = ["run", "pubsub", "iam", "sqladmin", "servicenetworking", "artifactregistry"];

/** Google takes 6 to 30 lowercase letters, digits and dashes */
const accountId = (...parts: string[]) =>
  cloudName(...parts)
    .toLowerCase()
    .slice(0, 30)
    .replace(/-+$/, "")
    .padEnd(6, "0");

const serviceAccountName = (component: Component) => `${component.name}_sa`;

/** imm_queue routes a push by this name: the queue's, or "<queue>.<worker module>" on a pub_sub */
const subscriptionName = ({ cloudId, type }: ReleaseQueue, worker: Component) =>
  type === "queue" ? cloudId : `${cloudId}.${toUpperCamel(worker.app)}`;

const topicRef = ({ id, owned }: ReleaseQueue, suffix: string = "") =>
  owned
    ? `google_pubsub_topic.${hclName(id)}${suffix}`
    : `data.google_pubsub_topic.${hclName(id)}${suffix}`;

/** Created by the release holding the queue's app; any other release looks them up by name */
const broker = (q: ReleaseQueue) =>
  q.owned
    ? `# Named as imm_queue finds it
resource "google_pubsub_topic" "${hclName(q.id)}" {
  name       = "${q.cloudId}"
  depends_on = [google_project_service.apis]
}

resource "google_pubsub_topic" "${hclName(q.id)}_dlq" {
  name       = "${q.cloudId}-dlq"
  depends_on = [google_project_service.apis]
}

# Holds dead letters until someone reads them: a topic without a subscription drops them
resource "google_pubsub_subscription" "${hclName(q.id)}_dlq" {
  name                       = "${q.cloudId}-dlq"
  topic                      = google_pubsub_topic.${hclName(q.id)}_dlq.id
  message_retention_duration = "604800s"
  expiration_policy {
    ttl = ""
  }
}`
    : `data "google_pubsub_topic" "${hclName(q.id)}" {
  name = "${q.cloudId}"
}

data "google_pubsub_topic" "${hclName(q.id)}_dlq" {
  name = "${q.cloudId}-dlq"
}`;

const publishGrant = (q: ReleaseQueue) => (publisher: Component) =>
  `resource "google_pubsub_topic_iam_member" "${hclName(q.id)}_${publisher.name}_publish" {
  topic  = ${topicRef(q)}.name
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:\${google_service_account.${serviceAccountName(publisher)}.email}"
}`;

const publisherAccount =
  (_appData: AppData, { env }: Release) =>
  (publisher: Component) =>
    `resource "google_service_account" "${serviceAccountName(publisher)}" {
  account_id = "${accountId(env, publisher.name)}"
}`;

/** Databases are reached on their private addresses */
const VPC_ACCESS = `    vpc_access {
      network_interfaces {
        network    = var.network
        subnetwork = var.subnetwork
      }
      egress = "PRIVATE_RANGES_ONLY"
    }`;

const cloudRunWorker =
  (appData: AppData, release: Release, queues: ReleaseQueue[], settings: Setting[]) =>
  (worker: Component) => {
    const { env } = release,
      q = queueOfWorker(queues, worker),
      sa = serviceAccountName(worker);
    return `resource "google_service_account" "${sa}" {
  account_id = "${accountId(env, worker.name)}"
}

resource "google_service_account" "${worker.name}_push" {
  account_id = "${accountId(env, worker.name, "push")}"
}

resource "google_cloud_run_v2_service" "${worker.name}" {
  name       = "${cloudName(env, appData.AppNameSnake, worker.name)}"
  location   = var.region
  ingress    = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  depends_on = [${["google_project_service.apis", ...savedSettingsFirst(release, settings)].join(", ")}]
  template {
    service_account = google_service_account.${sa}.email
    scaling {
      min_instance_count = 0
      max_instance_count = var.${worker.name}_max_concurrency
    }
    containers {
      image = "\${local.registry}/${worker.name}:\${var.image_tag}"
      ports {
        container_port = ${CONTAINER_PORT}
      }
      startup_probe {
        http_get {
          path = "/healthz"
        }
      }
${envBlocks(releaseEnv(appData, release, worker, settings))}
    }
${VPC_ACCESS}
  }
}

resource "google_cloud_run_v2_service_iam_member" "${worker.name}_invoker" {
  name     = google_cloud_run_v2_service.${worker.name}.name
  location = google_cloud_run_v2_service.${worker.name}.location
  role     = "roles/run.invoker"
  member   = "serviceAccount:\${google_service_account.${worker.name}_push.email}"
}

# Pub/Sub signs each push with the push account's token
resource "google_service_account_iam_member" "${worker.name}_push_token" {
  service_account_id = google_service_account.${worker.name}_push.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = local.pubsub_agent
}

resource "google_pubsub_subscription" "${worker.name}" {
  name                 = "${subscriptionName(q, worker)}"
  topic                = ${topicRef(q)}.id
  ack_deadline_seconds = 600
  push_config {
    push_endpoint = google_cloud_run_v2_service.${worker.name}.uri
    oidc_token {
      service_account_email = google_service_account.${worker.name}_push.email
    }
  }
  dead_letter_policy {
    dead_letter_topic     = ${topicRef(q, "_dlq")}.id
    max_delivery_attempts = 5
  }
}

resource "google_pubsub_subscription_iam_member" "${worker.name}_consume" {
  subscription = google_pubsub_subscription.${worker.name}.name
  role         = "roles/pubsub.subscriber"
  member       = "serviceAccount:\${google_service_account.${sa}.email}"
}

# Pub/Sub moves failed messages: it publishes to the dead-letter topic and acks here
resource "google_pubsub_subscription_iam_member" "${worker.name}_dlq_ack" {
  subscription = google_pubsub_subscription.${worker.name}.name
  role         = "roles/pubsub.subscriber"
  member       = local.pubsub_agent
}

resource "google_pubsub_topic_iam_member" "${worker.name}_dlq_publish" {
  topic  = ${topicRef(q, "_dlq")}.name
  role   = "roles/pubsub.publisher"
  member = local.pubsub_agent
}`;
  };

const projectServices = `resource "google_project_service" "apis" {
  for_each           = toset([${APIS.map((api) => `"${api}.googleapis.com"`).join(", ")}])
  service            = each.value
  disable_on_destroy = false
}

data "google_project" "current" {
  project_id = local.project
}

locals {
  pubsub_agent = "serviceAccount:service-\${data.google_project.current.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}`;

/** Everything the release needs for its off-server queues; "" when it has none */
const gcpQueues = (
  appData: AppData,
  release: Release,
  queues: ReleaseQueue[],
  settings: Setting[],
) => {
  const publishers = [...new Set(queues.flatMap((q) => q.publishers))];
  return queues.length
    ? [
        projectServices,
        ...queues.map(broker),
        ...publishers.map(publisherAccount(appData, release)),
        ...queues.flatMap((q) => q.publishers.map(publishGrant(q))),
        ...functionWorkers(queues).map(cloudRunWorker(appData, release, queues, settings)),
      ].join("\n\n")
    : "";
};

export { gcpQueues, serviceAccountName, VPC_ACCESS };
