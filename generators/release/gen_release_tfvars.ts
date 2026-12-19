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

const PROXY_EXAMPLES: Record<Cloud, string> = {
  aws: `# trusted_proxies  = ["10.0.1.0/24", "10.0.2.0/24"]  # your load balancer's subnets`,
  gcp: `# trusted_proxies  = ["169.254.0.0/16", "203.0.113.10/32"]  # Cloud Run's own, your load balancer's IP`,
  azure: `# trusted_proxies  = [...]  # keep main.tf's defaults, then add e.g. Front Door's ranges`,
};

// The proxies in front of the app, for its clients' IPs
const clientIpValues = (cloud: Cloud) => [
  ``,
  `# A load balancer or CDN in front: list it, or its IP counts as every user's (sign-in lockout).`,
  `# SECURITY WARNING: only your own proxies, or anyone can fake their IP. See main.tf.`,
  PROXY_EXAMPLES[cloud],
  `# client_ip_header = "x-forwarded-for"`,
  `# client_ip_ranges = ["10.0.0.0/8"]  # private ranges users connect from`,
];

const CLOUDS_WITHOUT_INFISICAL: Cloud[] = ["azure"];

const secretValues = (cloud: Cloud, { env }: Release) =>
  CLOUDS_WITHOUT_INFISICAL.includes(cloud)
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
  const queues = releaseQueues(appData, release, cloud),
    web = runnable(release.components).some((c) => hasEndpoint(appData, c));
  return [
    `# ${terraformName(release, cloud)}: plain values, written once by immutable -release, then yours.`,
    `# image_tag = "<git sha>"  # set by the image pipeline`,
    ...CLOUD_VALUES[cloud].filter((line) => web || !line.includes("ingress_cidrs")),
    ...(web ? clientIpValues(cloud) : []),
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
