/**
 * The rules of an AWS security group that let web traffic in.
 *
 * @module generators/release/terraform/tf_aws_ingress
 * @example
 * ```ts
 * import { ingressRule, FROM_CALLERS } from "@/generators/release/terraform/tf_aws_ingress";
 * ingressRule(FROM_CALLERS)(443); // an ingress block for port 443, from var.ingress_cidrs
 * ```
 */
import { attributes } from "./hcl";

type Source = [string, string];

const FROM_CALLERS: Source = ["cidr_blocks", "var.ingress_cidrs"];
const FROM_LOAD_BALANCER: Source = ["security_groups", "[aws_security_group.public.id]"];

const ingressRule = (source: Source) => (port: number) =>
  `  ingress {
${attributes([["from_port", `${port}`], ["to_port", `${port}`], ["protocol", `"tcp"`], source], 4)}
  }`;

export { ingressRule, FROM_CALLERS, FROM_LOAD_BALANCER };
