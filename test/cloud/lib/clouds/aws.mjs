/**
 * AWS on floci: ECS, ECR, RDS, SQS and Lambda.
 *
 * @module test/cloud/lib/clouds/aws
 * @example
 * ```js
 * import { aws } from "./clouds/aws.mjs";
 * const { override, firstTargets } = aws;
 * ```
 */
import { docker, run, waitFor } from "../exec.mjs";
import { findContainer } from "../containers.mjs";
import { IMAGES, IMAGE_TAG, trustedName } from "../sample.mjs";

const ENDPOINT = "http://localhost:4566";
/** The same emulator, from a container */
const INSIDE = "http://host.docker.internal:4566";
const WEB = /ecs-.*-web$/;
const SERVICES = "ec2 ecr ecs iam lambda logs rds secretsmanager sqs sts".split(" ");
const LOGIN = { AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test", AWS_PAGER: "" };

const override = `provider "aws" {
  region                      = var.region
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  endpoints {
${SERVICES.map((service) => `    ${service} = "${INSIDE}"`).join("\n")}
  }
}
`;

const cli = async (args) => {
  const base = ["--endpoint-url", ENDPOINT, "--region", "us-east-1", "--output", "json"],
    output = await run("aws", [...base, ...args], { env: LOGIN, log: "aws_cli" });
  return output ? JSON.parse(output) : {};
};

const pushImage = async (terraform, component) => {
  const { repository_url } = await terraform.show(`aws_ecr_repository.${component}`),
    target = `${repository_url}:${IMAGE_TAG}`;
  await docker(["tag", trustedName("aws", component), target]);
  return docker(["push", target], { log: "push_aws" });
};

const emptyRegistry = async (repositoryName) => {
  const at = ["--repository-name", repositoryName],
    { imageIds } = await cli(["ecr", "list-images", ...at]);
  return cli(["ecr", "batch-delete-image", ...at, "--image-ids", JSON.stringify(imageIds)]);
};

const forceNewTasks = async (env) => {
  const { clusterArns } = await cli(["ecs", "list-clusters"]),
    cluster = clusterArns.find((arn) => arn.includes(`/${env}-`)),
    { serviceArns } = await cli(["ecs", "list-services", "--cluster", cluster]);
  return Promise.all(
    serviceArns.map((service) =>
      cli([
        ...["ecs", "update-service", "--cluster", cluster],
        ...["--service", service, "--force-new-deployment"],
      ]),
    ),
  );
};

/** New tasks, which read their settings again. Done when the old one is gone and a new one answers */
const restart = async ({ env }) => {
  const old = await findContainer(WEB);
  await forceNewTasks(env);
  return waitFor(
    "the new tasks",
    async () => {
      const running = await docker(["ps", "-q", "--no-trunc"]);
      return !running.includes(old) && findContainer(WEB);
    },
    180,
  );
};

const deadLetters = async (env) => {
  const { QueueUrl } = await cli(["sqs", "get-queue-url", "--queue-name", `${env}-jobs-dlq`]),
    { Attributes } = await cli([
      ...["sqs", "get-queue-attributes", "--queue-url", QueueUrl],
      ...["--attribute-names", "ApproximateNumberOfMessages"],
    ]);
  return Number(Attributes.ApproximateNumberOfMessages);
};

const aws = {
  name: "aws",
  title: "AWS (floci)",
  queue: { handler: "sqs", processOn: "lambda" },
  queueName: "SQS and Lambda",
  override,
  firstTargets: [...IMAGES.map((name) => `aws_ecr_repository.${name}`), "aws_db_instance.cloud_db"],
  queueTarget: "aws_sqs_queue.jobs",
  settings: { CLOUD_TEST_SQS: INSIDE },
  prepare: async () => () => null,
  publishImages: (terraform) =>
    Promise.all(IMAGES.map((component) => pushImage(terraform, component))),
  emptyRegistries: async () => {
    const { repositories } = await cli(["ecr", "describe-repositories"]);
    return Promise.all(repositories.map(({ repositoryName }) => emptyRegistry(repositoryName)));
  },
  restart,
  database: async (terraform) => {
    const { address, port } = await terraform.show("aws_db_instance.cloud_db");
    return { host: address, port };
  },
  web: WEB,
  webResource: "aws_ecs_task_definition.web",
  webEnv: ({ container_definitions }) => JSON.parse(container_definitions)[0].environment,
  authorities: "/etc/ssl/aws-databases.pem",
  deadLetters,
  /** The generated queue retries after function_timeout * 6 seconds: six minutes a try */
  hurryRetries: async (env) => {
    const { QueueUrl } = await cli(["sqs", "get-queue-url", "--queue-name", `${env}-jobs`]);
    return cli([
      ...["sqs", "set-queue-attributes", "--queue-url", QueueUrl],
      ...["--attributes", "VisibilityTimeout=2"],
    ]);
  },
};

export { aws };
