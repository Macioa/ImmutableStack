/**
 * AWS Terraform for a public release (-public): one internet-facing HTTPS load balancer in front of
 * every API and UI. The containers take web traffic from it alone.
 *
 * All share its hostname: the first component gets port 443, the others their own port, or the next
 * free one when two would share it. Health checks take any answer below 500, since an API has no page
 * at / and a prod app answers plain HTTP with a redirect.
 *
 * @module generators/release/terraform/tf_aws_public
 * @example
 * ```ts
 * import { publicRoutes, awsLoadBalancer } from "@/generators/release/terraform/tf_aws_public";
 * const routes = publicRoutes(endpoints); // [{ component: web, port: 443 }, { component: partner, port: 4003 }]
 * const tf = awsLoadBalancer(appData, release, routes);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { shortName } from "@/utils/string";
import { containerPort } from "@/generators/init_docker/docker_names";
import { attributes } from "./hcl";
import { cloudName, releaseResource } from "./tf_common";
import { FROM_CALLERS, ingressRule } from "./tf_aws_ingress";
import type { Release } from "../gen_release_dockerfile";

type PublicRoute = { component: Component; port: number };

const HTTP = 80;
const HTTPS = 443;
/** Load balancers and target groups take 32 characters */
const MAX_NAME = 32;

const PUBLIC_VARIABLES = `# The ACM certificate of the address the APIs are called at, in this region
variable "certificate_arn" {
  type = string
}

# Empty: subnet_ids. Set it when the containers run in private subnets: a load balancer needs public ones
variable "public_subnet_ids" {
  type    = list(string)
  default = null
}`;

/** Every pass moves past one taken port at most, so as many passes as ports always end on a free one */
const nextFree = (taken: number[], wanted: number) =>
  taken.reduce((port) => (taken.includes(port) ? port + 1 : port), wanted);

const addRoute = (routes: PublicRoute[], component: Component): PublicRoute[] => {
  const taken = [HTTP, HTTPS, ...routes.map(({ port }) => port)],
    port = routes.length ? nextFree(taken, containerPort(component)) : HTTPS;
  return [...routes, { component, port }];
};

/** The load balancer's port for each component with an endpoint */
const publicRoutes = (endpoints: Component[]) => endpoints.reduce(addRoute, []);

const listenerName = ({ name }: Component) => `aws_lb_listener.${name}`;

const route =
  (appData: AppData, release: Release) =>
  ({ component, port }: PublicRoute) => {
    const { name } = component,
      full = cloudName(releaseResource(appData, release), name);
    return `resource "aws_lb_target_group" "${name}" {
  name        = "${shortName(full, MAX_NAME)}"
  port        = ${containerPort(component)}
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = local.vpc_id
  health_check {
    path    = "/"
    matcher = "200-499"
  }
}

resource "aws_lb_listener" "${name}" {
  load_balancer_arn = aws_lb.public.arn
  port              = ${port}
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.${name}.arn
  }
}`;
  };

const awsLoadBalancer = (appData: AppData, release: Release, routes: PublicRoute[]) => {
  const name = releaseResource(appData, release),
    ports = [HTTP, ...routes.map(({ port }) => port)],
    publicPorts = routes.map(({ component, port }): [string, string] => [
      component.name,
      `${port}`,
    ]);
  return `# Anyone in ingress_cidrs may call the APIs here, and nothing else
resource "aws_security_group" "public" {
  name   = "${name}-public"
  vpc_id = local.vpc_id
${ports.map(ingressRule(FROM_CALLERS)).join("\n")}
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_lb" "public" {
  name               = "${shortName(name, MAX_NAME)}"
  load_balancer_type = "application"
  security_groups    = [aws_security_group.public.id]
  subnets            = var.public_subnet_ids != null ? var.public_subnet_ids : local.subnet_ids
}

resource "aws_lb_listener" "to_https" {
  load_balancer_arn = aws_lb.public.arn
  port              = ${HTTP}
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      port        = "${HTTPS}"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

${routes.map(route(appData, release)).join("\n\n")}

# Point the certificate's domain here
output "public_host" {
  value = aws_lb.public.dns_name
}

output "public_ports" {
  value = {
${attributes(publicPorts, 4)}
  }
}`;
};

/** Joins a component's containers to its target group */
const loadBalanced = (component: Component) => `
  health_check_grace_period_seconds = 60
  load_balancer {
    target_group_arn = aws_lb_target_group.${component.name}.arn
    container_name   = "${component.name}"
    container_port   = ${containerPort(component)}
  }`;

export { PUBLIC_VARIABLES, publicRoutes, awsLoadBalancer, loadBalanced, listenerName };
export type { PublicRoute };
