/**
 * Lets a deployment name its cloud queues: config/runtime.exs hands imm_queue the QUEUE_NAME_PREFIX,
 * GOOGLE_CLOUD_PROJECT and SERVICE_BUS_CONNECTION_STRING that Terraform sets. Skipped when the project
 * pins another imm_queue, which may not know the prefix: Terraform then keeps the plain names too.
 *
 * @module injectors/add_queue/inject_queue_names
 * @example
 * ```ts
 * import { inject_queue_names } from "@/injectors/add_queue/inject_queue_names";
 * await inject_queue_names(appData);
 * ```
 */
import { join } from "@/utils/path";
import { immLibDep } from "@/utils/imm_libs";
import { readIfExists } from "@/utils/read_file";
import { AppData } from "@/readers/get_app_data";
import { inject_before_prod } from "../shared/runtime_config";

const MARKER = "QUEUE_NAME_PREFIX";

const queueNames = (
  camel: string,
) => `# Cloud queues (sqs, google_pubsub, service_bus), set by Terraform: names start with the env, so several
# envs fit in one account
if prefix = ${camel}.Settings.get("${MARKER}") do
  config :imm_queue,
    sqs: [name_prefix: prefix],
    google_pubsub: [name_prefix: prefix],
    service_bus: [name_prefix: prefix]
end

if project = ${camel}.Settings.get("GOOGLE_CLOUD_PROJECT") do
  config :imm_queue, google_pubsub: [project: project]
end

if connection = ${camel}.Settings.get("SERVICE_BUS_CONNECTION_STRING") do
  config :imm_queue, service_bus: [connection_string: connection]
end
`;

const inject_queue_names = async (appData: AppData) => {
  const { UmbrellaDir, AppNameCamel } = appData,
    config = readIfExists(join(UmbrellaDir, "config", "config.exs"));
  return config.includes(immLibDep("imm_queue"))
    ? inject_before_prod(
        appData,
        { marker: MARKER, block: queueNames(AppNameCamel) },
        "inject_queue_names",
      )
    : [];
};

export { inject_queue_names };
