/**
 * Small HCL pieces more than one cloud's Terraform uses: block names, aligned attributes
 * and container env blocks.
 *
 * @module generators/release/terraform/hcl
 * @example
 * ```ts
 * import { hclName, attributes, envBlocks } from "@/generators/release/terraform/hcl";
 * hclName("order-events"); // order_events
 * attributes([["name", `"web"`], ["essential", "true"]], 6);
 * envBlocks([["DATABASE_USER", `"postgres"`]]);
 * ```
 */

/** A queue id as a Terraform block name, which takes no dashes or dots */
const hclName = (id: string) => id.replace(/\W/g, "_");

type Pairs = [string, string][];

/** [name, HCL expression] pairs, one per line with their = aligned, as terraform fmt writes them */
const attributes = (pairs: Pairs, indent: number) => {
  const width = Math.max(...pairs.map(([name]) => name.length));
  return pairs
    .map(([name, value]) => `${" ".repeat(indent)}${name.padEnd(width)} = ${value}`)
    .join("\n");
};

/** [name, HCL expression] pairs as a container's env blocks (Cloud Run and Azure Container Apps) */
const envBlocks = (pairs: Pairs) =>
  pairs
    .map(
      ([name, value]) =>
        `      env {\n        name  = "${name}"\n        value = ${value}\n      }`,
    )
    .join("\n");

export { hclName, attributes, envBlocks };
