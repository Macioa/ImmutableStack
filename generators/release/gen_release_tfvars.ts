/**
 * Writes a release's plain Terraform values once, as <release name>.auto.tfvars beside its main.tf:
 * region, project or network, and the batch and concurrency overrides, commented. Never secrets:
 * those come from Infisical (infisical_project_id, or infisical run -- terraform apply).
 *
 * @module generators/release/gen_release_tfvars
 * @example
 * ```ts
 * import { gen_release_tfvars } from "@/generators/release/gen_release_tfvars";
 * await gen_release_tfvars(appData, { env: "prod", components }, "aws");
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { terraformName, terraformDir, type Release } from "./gen_release_dockerfile";
import { functionWorkers, releaseQueues, type ReleaseQueue } from "./terraform/tf_queues";
import { endpointsOf, isProd, type Cloud } from "./terraform/tf_common";

const CLOUD_VALUES: Record<Cloud, string[]> = {
  aws: [
    `region = "us-east-1"`,
    `# vpc_id     = "vpc-..."       # empty: the account's default VPC`,
    `# subnet_ids = ["subnet-..."]  # empty: that VPC's subnets`,
    `# ingress_cidrs = ["0.0.0.0/0"]`,
    `# certificate_arn = "arn:aws:acm:..."  # required by a -public release`,
    `# public_subnet_ids = ["subnet-..."]   # -public: empty, subnet_ids`,
  ],
  gcp: [
    `region = "us-central1"`,
    `# project    = "my-project"  # empty: the project of the gcloud credentials`,
    `# network    = "default"`,
    `# subnetwork = "default"`,
    `# public_access = true       # anyone may call; false: only callers with a Google login`,
  ],
  azure: [
    `# location = "eastus"`,
    `# subscription_id = "..."`,
    `# ingress_cidrs = ["203.0.113.0/24"]  # who may call; required unless the release is -public`,
  ],
};

/** Values that only matter to a release with something to call */
const WEB_ONLY = /ingress_cidrs|public_access|certificate_arn|public_subnet_ids/;

const passwordSources = ({ env }: Release) => [
  `# Secrets never go here. Database passwords, most specific first:`,
  `#   TF_VAR_db_password (infisical run --env=${env} -- terraform apply),`,
  `#   <PREFIX>_DATABASE_PASSWORD in the Infisical project below, or a generated one.`,
];

const secretValues = (release: Release) => {
  const { env } = release;
  return [
    ``,
    ...passwordSources(release),
    `# TF_VAR_infisical_client_id and TF_VAR_infisical_client_secret are the machine identity the`,
    `# containers read their settings with${isProd(env) ? ", all of them from this project (required)" : " (optional)"}.`,
    `# infisical_project_id = "..."`,
    `# infisical_env        = "${env}"`,
    `# infisical_host       = "https://app.infisical.com"`,
  ];
};

const functionValues = (queues: ReleaseQueue[]) => [
  `# Function workers (process_on): messages per call and concurrent calls at most`,
  `# batch_size = 1`,
  ...queues.flatMap(({ workers, maxConcurrency }) =>
    workers.map(({ name }) => `# ${name}_max_concurrency = ${maxConcurrency}`),
  ),
];

const containerAppValues = (queues: ReleaseQueue[]) => {
  const workers = functionWorkers(queues);
  return workers.length
    ? [
        `# Workers on Container Apps (process_on): copies running with an empty queue, and at most`,
        ...workers.flatMap(({ name }) => [
          `# ${name}_min_replicas = 0`,
          `# ${name}_max_replicas = 1`,
        ]),
      ]
    : [];
};

const queueValues = (queues: ReleaseQueue[], cloud: Cloud) => {
  const values = cloud === "azure" ? containerAppValues : functionValues;
  return queues.length ? [``, ...values(queues)] : [];
};

const tfvars = (appData: AppData, release: Release, cloud: Cloud) => {
  const queues = releaseQueues(appData, release, cloud),
    web = endpointsOf(appData, release).length > 0;
  return [
    `# ${terraformName(release, cloud)}: plain values, written once by immutable -release, then yours.`,
    `# image_tag = "<git sha>"  # set by the image pipeline`,
    ...CLOUD_VALUES[cloud].filter((line) => web || !WEB_ONLY.test(line)),
    ...secretValues(release),
    ...queueValues(queues, cloud),
    ``,
  ].join("\n");
};

const gen_release_tfvars = (appData: AppData, release: Release, cloud: Cloud) =>
  generateFileOnce(
    {
      dir: terraformDir(appData, release, cloud),
      filename: `${terraformName(release, cloud)}.auto.tfvars`,
      content: tfvars(appData, release, cloud),
    },
    "gen_release_tfvars",
  );

export { gen_release_tfvars };
