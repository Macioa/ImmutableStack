/**
 * Objects as the JSON files a project holds: indented by two, ending in a newline.
 *
 * @module utils/json
 * @example
 * ```ts
 * import { asJson } from "@/utils/json";
 * await writeFile("typedoc.json", asJson({ entryPoints: ["."] }));
 * ```
 */
const asJson = (config: object) => `${JSON.stringify(config, null, 2)}\n`;

export { asJson };
