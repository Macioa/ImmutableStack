/**
 * The queues a release touches on a cloud when their workers run off the server (process_on):
 * which release owns the broker, which components publish and which workers run as functions.
 *
 * @module generators/release/terraform/tf_queues
 * @example
 * ```ts
 * import { releaseQueues, functionWorkers } from "@/generators/release/terraform/tf_queues";
 * const queues = releaseQueues(appData, release, "aws"),
 *   workers = functionWorkers(queues);
 * ```
 */
import { join } from "@/utils/path";
import { readIfExists } from "@/utils/read_file";
import { AppData } from "@/readers/get_app_data";
import { get_components, type Component } from "@/readers/get_components";
import {
  get_function_queues,
  type FunctionProcessOn,
  type FunctionQueue,
} from "@/readers/get_process_on";
import { runnable } from "@/generators/init_docker/docker_names";
import type { Release } from "../gen_release_dockerfile";
import { cloudName, type Cloud, type Setting } from "./tf_common";

type ReleaseQueue = FunctionQueue & {
  /** its name on the cloud: the queue id, after the env when the project reads QUEUE_NAME_PREFIX */
  cloudId: string;
  /** the release holds the queue's app: it creates the broker; other releases look it up */
  owned: boolean;
  /** the queue's workers in this release, run as functions */
  workers: Component[];
  /** the release's server components: they publish when the release owns the queue */
  publishers: Component[];
};

const CLOUD_OF: Record<FunctionProcessOn, Cloud> = {
  lambda: "aws",
  cloud_run: "gcp",
  container_app: "azure",
};

const has = (components: Component[]) => (c?: Component) =>
  !!c && components.some(({ name }) => name === c.name);

/** The worker components of a release that run as functions */
const functionWorkers = (queues: ReleaseQueue[]) => queues.flatMap(({ workers }) => workers);

const PREFIX_SETTING = "QUEUE_NAME_PREFIX";

/** A project made before its runtime.exs read the setting keeps the plain names its app uses */
const namePrefix = ({ UmbrellaDir }: AppData, { env }: Release) =>
  readIfExists(join(UmbrellaDir, "config", "runtime.exs")).includes(PREFIX_SETTING)
    ? `${cloudName(env)}-`
    : "";

const toReleaseQueue =
  ({ components }: Release, prefix: string) =>
  (queue: FunctionQueue): ReleaseQueue => {
    const workers = components.filter(has(queue.workerComponents));
    return {
      ...queue,
      cloudId: `${prefix}${queue.id}`,
      owned: has(components)(queue.queue),
      workers,
      publishers: [],
    };
  };

/** What the app needs to find its queues, when it reads them: the name prefix, and Google's project */
const queueSettings = (
  appData: AppData,
  release: Release,
  queues: ReleaseQueue[],
  cloud: Cloud,
): Setting[] => {
  const prefix = namePrefix(appData, release),
    project: Setting[] = cloud === "gcp" ? [["GOOGLE_CLOUD_PROJECT", "local.project"]] : [];
  return queues.length && prefix ? [[PREFIX_SETTING, `"${prefix}"`], ...project] : [];
};

/** The release's components that run as servers: all but the workers that run as functions */
const serverComponents = ({ components }: Release, queues: ReleaseQueue[]) => {
  const workers = functionWorkers(queues);
  return runnable(components).filter((c) => !workers.includes(c));
};

/** The release's off-server queues on cloud: those whose queue or a worker is in the release */
const releaseQueues = (appData: AppData, release: Release, cloud: Cloud): ReleaseQueue[] => {
  const queues = get_function_queues(appData, release.env, get_components(appData))
      .filter(({ processOn }) => CLOUD_OF[processOn] === cloud)
      .map(toReleaseQueue(release, namePrefix(appData, release)))
      .filter(({ owned, workers }) => owned || workers.length),
    servers = serverComponents(release, queues);
  return queues.map((q) => ({ ...q, publishers: q.owned ? servers : [] }));
};

/** Why an off-server queue is missing from the Terraform on cloud, "" when it is all there */
const queueWarning = (
  { components }: Release,
  cloud: Cloud,
  { id, processOn, queue }: FunctionQueue,
) => {
  const wanted = CLOUD_OF[processOn];
  if (wanted !== cloud)
    return `queue ${id} has process_on: :${processOn}, which needs -cloud ${wanted}, not ${cloud}: its worker is written as a server.`;
  return has(components)(queue)
    ? ""
    : `this release looks up queue ${id} and does not create it: first apply a release holding ${queue?.name || `${id}_queue`}, with the components that publish to it.`;
};

/** The warnings for the off-server queues whose workers are in the release */
const queueWarnings = (appData: AppData, release: Release, cloud: Cloud) =>
  get_function_queues(appData, release.env, get_components(appData))
    .filter(({ workerComponents }) => workerComponents.some(has(release.components)))
    .map((queue) => queueWarning(release, cloud, queue))
    .filter(Boolean);

/** The queue a function worker works */
const queueOfWorker = (queues: ReleaseQueue[], worker: Component) =>
  queues.find(({ workers }) => workers.includes(worker))!;

export {
  releaseQueues,
  queueSettings,
  queueWarnings,
  functionWorkers,
  serverComponents,
  queueOfWorker,
};
export type { ReleaseQueue };
