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
import { mark } from "@/utils/mark";

const gen_entity_api_response = async (generator: ImmutableGenerator, _typeDict: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel } = name,
    { LibDir } = AppData,
    dir = join(LibDir || "", "lib/typescript/requests"),
    filename = `${singleUpperCamel}Response.tsx`,
    contentInit = `import type { ${singleUpperCamel} } from "../state/${singleUpperCamel}";
import type { AnyApiResponse, ApiResponse, CountResponse, PartialResponse } from "./index";

type ${singleUpperCamel}Response = ApiResponse<${singleUpperCamel}>;
type Count${singleUpperCamel}Response = CountResponse;
type Partial${singleUpperCamel}Response = PartialResponse<${singleUpperCamel}>;
type All${singleUpperCamel}Response = AnyApiResponse<${singleUpperCamel}>;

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
