/**
 * Writes the TypeScript API response types for an entity.
 *
 * @module generators/gen_react/gen_entity_api_response
 * @example
 * ```ts
 * import { gen_entity_api_response } from "@/generators/gen_react/gen_entity_api_response";
 * await gen_entity_api_response(generator, typeDict);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "@/generators/gen_react";
import { GenTypes, ImmutableGenerator } from "@/commands/immutable_gen";
import { mark } from "../../repair";

const gen_entity_api_response = async (generator: ImmutableGenerator, _typeDict: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel } = name,
    { LibDir } = AppData,
    dir = join(LibDir || "", "lib/typescript/requests"),
    filename = `${singleUpperCamel}Response.tsx`,
    contentInit = `import type { ${singleUpperCamel} } from "../state/${singleUpperCamel}";

type BaseQuery = {
  query?: Record<string, any>;
};

type ${singleUpperCamel}Response = BaseQuery & {
  data: ${singleUpperCamel} | ${singleUpperCamel}[];
  count?: number;
};

type Count${singleUpperCamel}Response = {
  success_count: number;
  fail_count: number;
};

type Partial${singleUpperCamel}Response = BaseQuery & {
  success_count: number;
  fail_count: number;
  data: ${singleUpperCamel}[];
  failed: any[];
};

type All${singleUpperCamel}Response =
  | ${singleUpperCamel}Response
  | Count${singleUpperCamel}Response
  | Partial${singleUpperCamel}Response;

  export type { ${singleUpperCamel}Response, Count${singleUpperCamel}Response, Partial${singleUpperCamel}Response, All${singleUpperCamel}Response };
  `,
    content = `/**
 * Response types the ${singleUpperCamel} API answers with: one, many, a count or a partial result.
 *
 * @module requests/${singleUpperCamel}Response
 * @example
 * \`\`\`ts
 * import type { ${singleUpperCamel}Response } from "./requests/${singleUpperCamel}Response";
 * const response: ${singleUpperCamel}Response = { data: [] };
 * \`\`\`
 */
${mark({
  str: contentInit,
  entity: singleUpperCamel,
  type: "API_RESPONSE",
})}`;

  return generateFile({ dir, filename, content }, "gen_entity_api_response");
};

export { gen_entity_api_response };
