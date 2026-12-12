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
import { releaseQueues, type ReleaseQueue } from "./terraform/tf_queues";
import { hasEndpoint, type Cloud } from "./terraform/tf_common";
import { runnable } from "@/generators/init_docker/docker_names";

// The values each cloud's main.tf reads, as the lines of the file
const CLOUD_VALUES: Record<Cloud, string[]> = {
  aws: [
    `region = "us-east-1"`,
    `# vpc_id     = "vpc-..."       # empty: the account's default VPC`,
    `# subnet_ids = ["subnet-..."]  # empty: that VPC's subnets`,
    `# ingress_cidrs = ["0.0.0.0/0"]`,
  ],
  gcp: [
    `region = "us-central1"`,
    `# project    = "my-project"  # empty: the project of the gcloud credentials`,
    `# network    = "default"`,
    `# subnetwork = "default"`,
  ],
  azure: [`# location = "eastus"`, `# subscription_id = "..."`],
};

// Azure has no Infisical lookup yet
const secretValues = (cloud: Cloud, { env }: Release) =>
  cloud === "azure"
    ? []
    : [
        ``,
        `# Secrets never go here. Database passwords, most specific first:`,
        `#   TF_VAR_db_password (infisical run --env=${env} -- terraform apply),`,
        `#   <PREFIX>_DATABASE_PASSWORD in the Infisical project below, or a generated one.`,
        `# infisical_project_id = "..."`,
        `# infisical_env        = "${env}"`,
      ];

const queueValues = (queues: ReleaseQueue[]) =>
  queues.length
    ? [
        ``,
        `# Function workers (process_on): messages per call and concurrent calls at most`,
        `# batch_size = 1`,
        ...queues.flatMap(({ workers, maxConcurrency }) =>
          workers.map(({ name }) => `# ${name}_max_concurrency = ${maxConcurrency}`),
        ),
      ]
    : [];

const tfvars = (appData: AppData, release: Release, cloud: Cloud) => {
  const queues = cloud === "azure" ? [] : releaseQueues(appData, release, cloud),
    web = runnable(release.components).some((c) => hasEndpoint(appData, c));
  return [
    `# ${terraformName(release, cloud)}: plain values, written once by immutable -release, then yours.`,
    `# image_tag = "<git sha>"  # set by the image pipeline`,
    ...CLOUD_VALUES[cloud].filter((line) => web || !line.includes("ingress_cidrs")),
    ...secretValues(cloud, release),
    ...queueValues(queues),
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
