/**
 * AWS Terraform for queues whose workers run on Lambda (process_on: :lambda): the SQS queue and its
 * dead-letter queue, each Lambda function with its image, role, logs and event source mapping, the
 * database access a function needs, and the ECS task role that lets server components publish.
 *
 * @module generators/release/terraform/tf_aws_queue
 * @example
 * ```ts
 * import { awsQueues } from "@/generators/release/terraform/tf_aws_queue";
 * const tf = awsQueues(appData, release, releaseQueues(appData, release, "aws"));
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { databases, dbEnvPrefix, runnable } from "@/generators/init_docker/docker_names";
import { cloudName, releaseEnv, releaseResource } from "./tf_common";
import { functionWorkers, queueOfWorker, type ReleaseQueue } from "./tf_queues";
import type { Release } from "../gen_release_dockerfile";

// HCL names take underscores
const key = (id: string) => id.replace(/\W/g, "_");

// imm_queue names the SQS queue by the queue id, so the broker keeps that name
const queueRef = ({ id, owned }: ReleaseQueue) =>
  owned ? `aws_sqs_queue.${key(id)}` : `data.aws_sqs_queue.${key(id)}`;

const assumeRole = (service: string) => `jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "${service}" } }]
  })`;

// The release holding the queue's app creates it; any other release looks it up by name
const broker = (q: ReleaseQueue) =>
  q.owned
    ? `resource "aws_sqs_queue" "${key(q.id)}_dlq" {
  name                      = "${q.id}-dlq"
  message_retention_seconds = 1209600
}

# Named by the queue id, as imm_queue finds it. Visible longer than a function call may run
resource "aws_sqs_queue" "${key(q.id)}" {
  name                       = "${q.id}"
  visibility_timeout_seconds = var.function_timeout * 6
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.${key(q.id)}_dlq.arn
    maxReceiveCount     = 5
  })
}`
    : `data "aws_sqs_queue" "${key(q.id)}" {
  name = "${q.id}"
}`;

// Every server component of the release holding the queue's app may publish to it
const publishPolicy = (q: ReleaseQueue) =>
  q.publishers.length
    ? `resource "aws_iam_role_policy" "publish_${key(q.id)}" {
  # imm_queue calls CreateQueue and SetQueueAttributes on its first publish
  name = "publish-${q.id}"
  role = aws_iam_role.task.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["sqs:SendMessage", "sqs:GetQueueUrl", "sqs:GetQueueAttributes", "sqs:CreateQueue", "sqs:SetQueueAttributes"], Resource = ${queueRef(q)}.arn }]
  })
}`
    : "";

// The ECS tasks' own role (publish grants) and their logs
const taskRole = (appData: AppData, release: Release) => `resource "aws_iam_role" "task" {
  name               = "${releaseResource(appData, release)}-task"
  assume_role_policy = ${assumeRole("ecs-tasks.amazonaws.com")}
}

resource "aws_cloudwatch_log_group" "tasks" {
  name              = "/ecs/${releaseResource(appData, release)}"
  retention_in_days = 14
}`;

// Through the RDS Proxy when var.db_proxy is on: functions open many short connections
const lambdaDbHost = (db: Component) =>
  `var.db_proxy ? aws_db_proxy.${db.app}[0].endpoint : aws_db_instance.${db.app}.address`;

// A function holds few connections: each call is one process
const lambdaEnv = (appData: AppData, { components }: Release, worker: Component) => [
  ...releaseEnv(appData, components, worker, lambdaDbHost),
  ...databases(components).map((db): [string, string] => [
    `${dbEnvPrefix(appData, db)}_DATABASE_POOL_SIZE`,
    `"2"`,
  ]),
];

const envVariables = (pairs: [string, string][]) =>
  pairs.map(([name, value]) => `      ${name} = ${value}`).join("\n");

// Functions reach the databases inside the VPC
const vpcAccess = (worker: Component, withDb: boolean) =>
  withDb
    ? {
        policy: `

resource "aws_iam_role_policy_attachment" "${worker.name}_vpc" {
  role       = aws_iam_role.${worker.name}.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}`,
        config: `
  vpc_config {
    subnet_ids         = local.subnet_ids
    security_group_ids = [aws_security_group.app.id]
  }`,
      }
    : { policy: "", config: "" };

// The worker's image runs as a Lambda function; imm_queue starts the Lambda runtime from process_on
const lambdaWorker =
  (appData: AppData, release: Release, queues: ReleaseQueue[]) => (worker: Component) => {
    const name = cloudName(release.env, appData.AppNameSnake, worker.name),
      q = queueOfWorker(queues, worker),
      vpc = vpcAccess(worker, databases(release.components).length > 0);
    return `resource "aws_ecr_repository" "${worker.name}" {
  name = "${name}"
}

resource "aws_iam_role" "${worker.name}" {
  name               = "${name}"
  assume_role_policy = ${assumeRole("lambda.amazonaws.com")}
}

# Receive and delete on the queue, and logs
resource "aws_iam_role_policy_attachment" "${worker.name}_sqs" {
  role       = aws_iam_role.${worker.name}.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole"
}${vpc.policy}

resource "aws_cloudwatch_log_group" "${worker.name}" {
  name              = "/aws/lambda/${name}"
  retention_in_days = 14
}

resource "aws_lambda_function" "${worker.name}" {
  function_name                  = "${name}"
  role                           = aws_iam_role.${worker.name}.arn
  package_type                   = "Image"
  image_uri                      = "\${aws_ecr_repository.${worker.name}.repository_url}:\${var.image_tag}"
  timeout                        = var.function_timeout
  memory_size                    = 512
  reserved_concurrent_executions = var.${worker.name}_max_concurrency
  environment {
    variables = {
${envVariables(lambdaEnv(appData, release, worker))}
    }
  }${vpc.config}
  depends_on = [aws_cloudwatch_log_group.${worker.name}, aws_iam_role_policy_attachment.${worker.name}_sqs]
}

# Failed messages of a batch go back to the queue alone, then to the dead-letter queue
resource "aws_lambda_event_source_mapping" "${worker.name}" {
  event_source_arn        = ${queueRef(q)}.arn
  function_name           = aws_lambda_function.${worker.name}.arn
  batch_size              = var.batch_size
  function_response_types = ["ReportBatchItemFailures"]
}`;
  };

// An RDS Proxy per database, off unless var.db_proxy: it pools the functions' connections
const dbProxy =
  (appData: AppData, { env }: Release) =>
  (db: Component) => {
    const name = cloudName(env, db.app, "proxy");
    return `resource "aws_secretsmanager_secret" "${db.app}_proxy" {
  count = var.db_proxy ? 1 : 0
  name  = "${name}"
}

resource "aws_secretsmanager_secret_version" "${db.app}_proxy" {
  count         = var.db_proxy ? 1 : 0
  secret_id     = aws_secretsmanager_secret.${db.app}_proxy[0].id
  secret_string = jsonencode({ username = "postgres", password = local.db_passwords["${db.app}"] })
}

resource "aws_iam_role" "${db.app}_proxy" {
  count              = var.db_proxy ? 1 : 0
  name               = "${name}"
  assume_role_policy = ${assumeRole("rds.amazonaws.com")}
}

resource "aws_iam_role_policy" "${db.app}_proxy" {
  count = var.db_proxy ? 1 : 0
  role  = aws_iam_role.${db.app}_proxy[0].id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.${db.app}_proxy[0].arn }]
  })
}

resource "aws_db_proxy" "${db.app}" {
  count                  = var.db_proxy ? 1 : 0
  name                   = "${name}"
  engine_family          = "POSTGRESQL"
  role_arn               = aws_iam_role.${db.app}_proxy[0].arn
  vpc_subnet_ids         = local.subnet_ids
  vpc_security_group_ids = [aws_security_group.app.id]
  require_tls            = true
  auth {
    auth_scheme = "SECRETS"
    iam_auth    = "DISABLED"
    secret_arn  = aws_secretsmanager_secret.${db.app}_proxy[0].arn
  }
}

resource "aws_db_proxy_default_target_group" "${db.app}" {
  count         = var.db_proxy ? 1 : 0
  db_proxy_name = aws_db_proxy.${db.app}[0].name
}

resource "aws_db_proxy_target" "${db.app}" {
  count                  = var.db_proxy ? 1 : 0
  db_proxy_name          = aws_db_proxy.${db.app}[0].name
  target_group_name      = aws_db_proxy_default_target_group.${db.app}[0].name
  db_instance_identifier = aws_db_instance.${db.app}.identifier
}`;
  };

const FUNCTION_VARIABLES = `# Seconds a function call may run
variable "function_timeout" {
  type    = number
  default = 60
}`;

const DB_PROXY_VARIABLE = `# An RDS Proxy in front of each database, for the functions' connections
variable "db_proxy" {
  type    = bool
  default = false
}`;

// A release of functions only has no server to give a role
const hasServices = ({ components }: Release, workers: Component[]) =>
  runnable(components).some((c) => !workers.includes(c));

/** Everything the release needs for its off-server queues; "" when it has none */
const awsQueues = (appData: AppData, release: Release, queues: ReleaseQueue[]) => {
  const workers = functionWorkers(queues),
    dbs = workers.length ? databases(release.components) : [];
  return queues.length
    ? [
        FUNCTION_VARIABLES,
        ...(dbs.length ? [DB_PROXY_VARIABLE] : []),
        ...(hasServices(release, workers) ? [taskRole(appData, release)] : []),
        ...queues.map(broker),
        ...queues.map(publishPolicy),
        ...workers.map(lambdaWorker(appData, release, queues)),
        ...dbs.map(dbProxy(appData, release)),
      ]
        .filter(Boolean)
        .join("\n\n")
    : "";
};

export { awsQueues };
