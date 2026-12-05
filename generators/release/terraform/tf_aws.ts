/**
 * Builds the AWS Terraform for a release: databases, containers and their env.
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
import { CONTAINER_PORT, runnable, databases } from "@/generators/init_docker/docker_names";
import {
  COMMON_VARIABLES,
  INGRESS_VARIABLE,
  cloudName,
  appEnv,
  header,
  timeSeriesComment,
} from "./tf_common";
import type { Release } from "../gen_release_dockerfile";

const dbHost = (db: Component) => `aws_db_instance.${db.app}.address`;

// RDS has pgvector; TimescaleDB is not offered, so time series databases need another server
const database = (env: string) => (db: Component) =>
  `${timeSeriesComment("aws", db)}resource "aws_db_instance" "${db.app}" {
  identifier                = "${cloudName(env, db.app)}"
  engine                    = "postgres"
  engine_version            = "17"
  instance_class            = "db.t4g.micro"
  allocated_storage         = 20
  db_name                   = "${db.app}"
  username                  = "postgres"
  password                  = var.db_password
  db_subnet_group_name      = aws_db_subnet_group.app.name
  vpc_security_group_ids    = [aws_security_group.app.id]
  final_snapshot_identifier = "${cloudName(env, db.app)}-final"
}`;

const containerEnv = (pairs: [string, string][]) =>
  pairs.map(([name, value]) => `        { name = "${name}", value = ${value} }`).join(",\n");

const service =
  (appData: AppData, { env, components }: Release) =>
  (component: Component) =>
    `resource "aws_ecr_repository" "${component.name}" {
  name = "${cloudName(env, appData.AppNameSnake, component.name)}"
}

resource "aws_ecs_task_definition" "${component.name}" {
  family                   = "${cloudName(env, appData.AppNameSnake, component.name)}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.task_execution.arn
  container_definitions = jsonencode([
    {
      name         = "${component.name}"
      image        = "\${aws_ecr_repository.${component.name}.repository_url}:\${var.image_tag}"
      essential    = true
      portMappings = [{ containerPort = ${CONTAINER_PORT} }]
      environment = [
${containerEnv(appEnv(appData, components, component, dbHost))}
      ]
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
    subnets          = var.subnet_ids
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = var.assign_public_ip
  }
}`;

const tf_aws = (appData: AppData, release: Release, name: string) => `${header("aws", name)}
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

# Public IPs only when the subnets have no NAT and the tasks must pull images themselves
variable "assign_public_ip" {
  type    = bool
  default = false
}

${INGRESS_VARIABLE}

${COMMON_VARIABLES}

provider "aws" {
  region = var.region
}

resource "aws_ecs_cluster" "app" {
  name = "${cloudName(release.env, appData.AppNameSnake)}"
}

resource "aws_iam_role" "task_execution" {
  name = "${cloudName(release.env, appData.AppNameSnake)}-task-execution"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ecs-tasks.amazonaws.com" } }]
  })
}

resource "aws_iam_role_policy_attachment" "task_execution" {
  role       = aws_iam_role.task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Components and databases reach each other inside the VPC
resource "aws_security_group" "app" {
  name   = "${cloudName(release.env, appData.AppNameSnake)}"
  vpc_id = var.vpc_id
  ingress {
    from_port = 0
    to_port   = 0
    protocol  = "-1"
    self      = true
  }
  ingress {
    from_port   = ${CONTAINER_PORT}
    to_port     = ${CONTAINER_PORT}
    protocol    = "tcp"
    cidr_blocks = var.ingress_cidrs
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_db_subnet_group" "app" {
  name       = "${cloudName(release.env, appData.AppNameSnake)}"
  subnet_ids = var.subnet_ids
}

${[...databases(release.components).map(database(release.env)), ...runnable(release.components).map(service(appData, release))].join("\n\n")}
`;

export { tf_aws };
