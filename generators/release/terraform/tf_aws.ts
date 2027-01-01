/**
 * Builds the AWS Terraform for a release: databases, containers and their env.
 *
 * RDS has pgvector but not TimescaleDB, so time series databases need another server.
 *
 * @module generators/release/terraform/tf_aws
 * @example
 * ```ts
 * import { tf_aws } from "@/generators/release/terraform/tf_aws";
 * const tf = tf_aws(appData, release, "prod__web");
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { containerPort, databases } from "@/generators/init_docker/docker_names";
import {
  SECRET_VARIABLES,
  INFISICAL_PROVIDER,
  infisical,
  dbPasswords,
  hasEndpoint,
  endpointsOf,
  releaseEnv,
  dbSettings,
  secretKey,
  savedSettings,
  savedSettingsFirst,
  dependsOn,
  queueVariables,
  cloudName,
  releaseResource,
  header,
  timeSeriesComment,
  type DbAccess,
  type Setting,
} from "./tf_common";
import { attributes } from "./hcl";
import {
  functionWorkers,
  queueSettings,
  releaseQueues,
  serverComponents,
  type ReleaseQueue,
} from "./tf_queues";
import { assumeRole, awsQueues, awsTls, LAMBDA_DB } from "./tf_aws_queue";
import { FROM_CALLERS, FROM_LOAD_BALANCER, ingressRule } from "./tf_aws_ingress";
import {
  PUBLIC_VARIABLES,
  awsLoadBalancer,
  listenerName,
  loadBalanced,
  publicRoutes,
} from "./tf_aws_public";
import type { Release } from "../gen_release_dockerfile";

const SERVER_DB: DbAccess = {
  host: (db) => `aws_db_instance.${db.app}.address`,
  tls: awsTls,
};

const database = (env: string) => (db: Component) =>
  `${timeSeriesComment("aws", db)}resource "aws_db_instance" "${db.app}" {
  identifier                = "${cloudName(env, db.app)}"
  engine                    = "postgres"
  engine_version            = "17"
  instance_class            = "db.t4g.micro"
  allocated_storage         = 20
  db_name                   = "${db.app}"
  username                  = "postgres"
  password                  = local.db_passwords["${db.app}"]
  db_subnet_group_name      = aws_db_subnet_group.app.name
  vpc_security_group_ids    = [aws_security_group.app.id]
  final_snapshot_identifier = "${cloudName(env, db.app)}-final"
}`;

const containerEnv = (pairs: [string, string][]) =>
  pairs.map(([name, value]) => `        { name = "${name}", value = ${value} }`).join(",\n");

const WEB_INGRESS_VARIABLE = `variable "ingress_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to reach the web containers, or the load balancer of a public release"
  default     = ["0.0.0.0/0"]
}`;

/** One rule per port the release's endpoints listen on, for its load balancer alone when it is public */
const webIngress = (endpoints: Component[], { isPublic }: Release) =>
  [...new Set(endpoints.map(containerPort))]
    .map(ingressRule(isPublic ? FROM_LOAD_BALANCER : FROM_CALLERS))
    .map((rule) => `\n${rule}`)
    .join("");

const publisherRoleAndLogs = (component: Component, publishes: boolean) =>
  publishes
    ? {
        role: `\n  task_role_arn            = aws_iam_role.task.arn`,
        logs: `
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.tasks.name
          awslogs-region        = var.region
          awslogs-stream-prefix = "${component.name}"
        }
      }`,
      }
    : { role: "", logs: "" };

const service =
  (appData: AppData, release: Release, queues: ReleaseQueue[], settings: Setting[]) =>
  (component: Component) => {
    const { env } = release,
      extras = publisherRoleAndLogs(component, queues.length > 0),
      isBalanced = Boolean(release.isPublic) && hasEndpoint(appData, component),
      ports = hasEndpoint(appData, component)
        ? [
            ["portMappings", `[{ containerPort = ${containerPort(component)} }]`] as [
              string,
              string,
            ],
          ]
        : [],
      definition: [string, string][] = [
        ["name", `"${component.name}"`],
        ["image", `"\${aws_ecr_repository.${component.name}.repository_url}:\${var.image_tag}"`],
        ["essential", "true"],
        ...ports,
      ];
    return `resource "aws_ecr_repository" "${component.name}" {
  name = "${cloudName(env, appData.AppNameSnake, component.name)}"
}

resource "aws_ecs_task_definition" "${component.name}" {
  family                   = "${cloudName(env, appData.AppNameSnake, component.name)}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.task_execution.arn${extras.role}
  container_definitions = jsonencode([
    {
${attributes(definition, 6)}
      environment = [
${containerEnv(releaseEnv(appData, release, component, settings))}
      ]${extras.logs}
    }
  ])
}

resource "aws_ecs_service" "${component.name}" {
  name            = "${cloudName(env, appData.AppNameSnake, component.name)}"
  cluster         = aws_ecs_cluster.app.id
  task_definition = aws_ecs_task_definition.${component.name}.arn
  desired_count   = 1
  launch_type     = "FARGATE"
  network_configuration {
    subnets          = local.subnet_ids
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = var.assign_public_ip
  }${isBalanced ? loadBalanced(component) : ""}${dependsOn([
    ...savedSettingsFirst(release, settings),
    ...(isBalanced ? [listenerName(component)] : []),
  ])}
}`;
  };

const ecsClusterAndRole = (
  appData: AppData,
  release: Release,
) => `resource "aws_ecs_cluster" "app" {
  name = "${releaseResource(appData, release)}"
}

resource "aws_iam_role" "task_execution" {
  name = "${releaseResource(appData, release)}-task-execution"
  assume_role_policy = ${assumeRole("ecs-tasks.amazonaws.com")}
}

resource "aws_iam_role_policy_attachment" "task_execution" {
  role       = aws_iam_role.task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}`;

const tf_aws = (appData: AppData, release: Release, name: string) => {
  const queues = releaseQueues(appData, release, "aws"),
    dbs = databases(release.components),
    settingsFor = (access: DbAccess) => [
      ...dbs.flatMap(dbSettings(appData, access)),
      ...queueSettings(appData, release, queues, "aws"),
    ],
    servers = serverComponents(release, queues).map(
      service(appData, release, queues, settingsFor(SERVER_DB)),
    ),
    endpoints = endpointsOf(appData, release),
    balancer = release.isPublic ? awsLoadBalancer(appData, release, publicRoutes(endpoints)) : "",
    saved = settingsFor(functionWorkers(queues).length ? LAMBDA_DB : SERVER_DB);
  return `${header("aws", name)}
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
${INFISICAL_PROVIDER}
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}

# Empty: the account's default VPC
variable "vpc_id" {
  type    = string
  default = null
}

# Empty: the subnets of that VPC
variable "subnet_ids" {
  type    = list(string)
  default = null
}

# Public IPs only when the subnets have no NAT and the tasks must pull images themselves
variable "assign_public_ip" {
  type    = bool
  default = false
}

${endpoints.length ? `${WEB_INGRESS_VARIABLE}\n\n` : ""}${release.isPublic ? `${PUBLIC_VARIABLES}\n\n` : ""}${SECRET_VARIABLES}
${queues.length ? `\n${queueVariables(queues)}\n` : ""}
${infisical(release.env)}

provider "aws" {
  region = var.region
}

data "aws_vpc" "default" {
  count   = var.vpc_id == null ? 1 : 0
  default = true
}

data "aws_subnets" "default" {
  count = var.subnet_ids == null ? 1 : 0
  filter {
    name   = "vpc-id"
    values = [local.vpc_id]
  }
}

locals {
  vpc_id     = var.vpc_id != null ? var.vpc_id : data.aws_vpc.default[0].id
  subnet_ids = var.subnet_ids != null ? var.subnet_ids : data.aws_subnets.default[0].ids
}

${dbPasswords(appData, release.components)}

${servers.length ? `${ecsClusterAndRole(appData, release)}\n\n` : ""}# Components and databases reach each other inside the VPC
resource "aws_security_group" "app" {
  name   = "${releaseResource(appData, release)}"
  vpc_id = local.vpc_id
  ingress {
    from_port = 0
    to_port   = 0
    protocol  = "-1"
    self      = true
  }${webIngress(endpoints, release)}
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_db_subnet_group" "app" {
  name       = "${releaseResource(appData, release)}"
  subnet_ids = local.subnet_ids
}

${[secretKey(appData, release), ...dbs.map(database(release.env)), savedSettings(appData, release, saved), balancer, ...servers, awsQueues(appData, release, queues)].filter(Boolean).join("\n\n")}
`;
};

export { tf_aws };
