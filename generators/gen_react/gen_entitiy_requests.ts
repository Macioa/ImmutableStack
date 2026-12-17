/**
 * Writes the TypeScript request functions (show, list with optional paging params, create, update, delete) for an entity.
 *
 * @module generators/gen_react/gen_entitiy_requests
 * @example
 * ```ts
 * import { gen_entity_requests } from "@/generators/gen_react/gen_entitiy_requests";
 * await gen_entity_requests(generator, typeDict);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/gen_react";
import { StringOnlyMap } from "@/utils/map";
import { CommentType, mark } from "@/utils/mark";
import { apiRequestBase } from "@/generators/gen_react/api_request_base";

const gen_entity_requests = async (generator: ImmutableGenerator, _typeDict: GenTypes) => {
  const { name, generate, AppData, target, tenant } = generator,
    { singleUpperCamel, singleLowerCamel, pluralUpperCamel, singleSnake } = name,
    { requests } = generate,
    { AppNameCamel, LibDir } = AppData,
    filedir = join(LibDir || "", "lib/typescript/requests/"),
    {
      imports: requestImports,
      constants,
      base,
    } = apiRequestBase(target?.Api, {
      names: ["dispatchSingle", "pageOf"],
      tenant,
    }),
    APIS = [
      gen_request_show,
      gen_request_list,
      gen_request_create,
      gen_request_update,
      gen_request_delete,
    ]
      .map((fn) => {
        return fn({
          singleUpperCamel,
          singleLowerCamel,
          pluralUpperCamel,
          AppNameCamel,
          singleSnake,
          base,
        });
      })
      .map((m) =>
        mark({ str: m, entity: singleUpperCamel, type: "REQUEST_API" }, "TS" as CommentType),
      )
      .join("\n"),
    imports = `/**
 * API requests for ${singleUpperCamel}: get, list, create, update and delete, storing results in its slice.
 *
 * @module requests/${singleUpperCamel}
 * @example
 * \`\`\`ts
 * import { request${pluralUpperCamel}, create${singleUpperCamel} } from "./requests/${singleUpperCamel}";
 * request${pluralUpperCamel}(dispatch);
 * \`\`\`
 */
import type { Dispatch } from "redux";
${requestImports}
import type { PageQuery } from "./index";
import { set${singleUpperCamel}, set${pluralUpperCamel}, set${pluralUpperCamel}Page } from "../state/${singleUpperCamel}";
import type { ${singleUpperCamel} } from "../state/${singleUpperCamel}";
import type { ${singleUpperCamel}Response, Count${singleUpperCamel}Response } from "./${singleUpperCamel}Response";
${constants}`,
    exports = `export { request${singleUpperCamel}, request${pluralUpperCamel}, create${singleUpperCamel}, update${singleUpperCamel}, delete${singleUpperCamel} };
`,
    content = [imports, APIS, exports].join("\n");
  return requests
    ? generateFile(
        { dir: filedir, filename: `${singleUpperCamel}.tsx`, content },
        "gen_entity_requests",
      )
    : null;
};

const gen_request_show = ({ singleUpperCamel, singleSnake, base }: StringOnlyMap) =>
  `const request${singleUpperCamel} = (id: string, dispatch: Dispatch) => 
    Request.API({ ${base}
      name: "fetch${singleUpperCamel}",
      route: \`${singleSnake}/\${id}\`,
      callback: (res: any) => dispatch(set${singleUpperCamel}(res.data))
    }, dispatch) as Promise<${singleUpperCamel}Response>;`;

const gen_request_list = ({
  pluralUpperCamel,
  singleSnake,
  singleUpperCamel,
  base,
}: StringOnlyMap) =>
  `const request${pluralUpperCamel} = (dispatch: Dispatch, query?: PageQuery) => 
    Request.API({ ${base}
      name: "fetch${pluralUpperCamel}",
      route: \`${singleSnake}\`,
      query,
      callback: (res: any) => {
        dispatch(set${pluralUpperCamel}(res.data));
        dispatch(set${pluralUpperCamel}Page(pageOf(res)));
      },
    }, dispatch) as Promise<${singleUpperCamel}Response>;`;

const gen_request_create = ({
  singleUpperCamel,
  singleLowerCamel,
  singleSnake,
  base,
}: StringOnlyMap) =>
  `const create${singleUpperCamel} = (${singleLowerCamel}: Partial<${singleUpperCamel}>, dispatch: Dispatch) =>
    Request.API({ ${base}
      name: "create${singleUpperCamel}",
      route: "${singleSnake}",
      options: {
        method: "POST",
        body: JSON.stringify(${singleLowerCamel}),
      },
      callback: dispatchSingle(dispatch, set${singleUpperCamel}),
    }, dispatch) as Promise<${singleUpperCamel}Response>;`;

const gen_request_update = ({
  singleUpperCamel,
  singleLowerCamel,
  singleSnake,
  base,
}: StringOnlyMap) =>
  `const update${singleUpperCamel} = (${singleLowerCamel}: ${singleUpperCamel}, dispatch: Dispatch) => 
    Request.API({ ${base}
      name: "update${singleUpperCamel}",
      route: "${singleSnake}",
      options: {
        method: "PUT",
        body: JSON.stringify(${singleLowerCamel}),
      },
      callback: dispatchSingle(dispatch, set${singleUpperCamel}),
    }, dispatch) as Promise<${singleUpperCamel}Response>;`;

const gen_request_delete = ({ singleUpperCamel, singleSnake, base }: StringOnlyMap) =>
  `const delete${singleUpperCamel} = (id: string, dispatch: Dispatch) => 
    Request.API({ ${base}
      name: "delete${singleUpperCamel}",
      route: \`${singleSnake}/\${id}\`,
      options: {
        method: "DELETE",
      },
    }, dispatch) as Promise<Count${singleUpperCamel}Response>;`;

export { gen_entity_requests };
