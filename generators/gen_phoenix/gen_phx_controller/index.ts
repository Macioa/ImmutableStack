/**
 * Writes a Phoenix controller by combining the requested index, show, create, update, delete and custom routes.
 *
 * @module generators/gen_phoenix/gen_phx_controller/index
 * @example
 * ```ts
 * import { gen_phx_controller } from "@/generators/gen_phoenix/gen_phx_controller/index";
 * await gen_phx_controller(generator, typeDict);
 * ```
 */
import { has_auth_app } from "@/utils/auth_app";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import {
  ImmutableContext,
  ImmutableController,
  ImmutableGenerator,
} from "@/commands/immutable_gen";
import { CommentType, mark } from "@/utils/mark";
import { log } from "@/utils/logger";
import { StringOnlyMap } from "@/utils/map";
import { routes as create_routes } from "./create_route";
import { route as custom_route } from "./custom_route";
import { routes as delete_routes } from "./delete_route";
import { gen_json_handler } from "./gen_json_handler";
import { routes as index_routes } from "./index_route";
import { routes as show_routes } from "./show_route";
import { routes as update_routes } from "./update_route";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";

/** Atoms by convention, quoted when the name is not a plain identifier (e.g. :"billing:read") */
const access_atom = (tag: string) =>
  /^[a-z_][a-zA-Z0-9_]*$/.test(tag) ? `:${tag}` : `:${JSON.stringify(tag)}`;

/** RequireAccess for the genfile's auth_tags; __auth_tags__/0 lets mix swagger.update document them. */
const auth_plug = (tags: string[] = []) =>
  tags.length
    ? `plug ${AUTH_API.ApiNameCamel}.Plugs.RequireAccess, [${tags.map(access_atom).join(", ")}]

@doc false
def __auth_tags__, do: ${JSON.stringify(tags)}
`
    : "";

/**
 * The @auth every action declares: :public without an auth app, :user when signed in is enough,
 * access: the genfile's auth_tags, owner: the selected account for a tenant entity.
 */
const auth_declaration = ({
  hasAuth,
  tags = [],
  tenant = false,
}: {
  hasAuth: boolean;
  tags?: string[];
  tenant?: boolean;
}) => {
  const access = tags.length
      ? `access: [${tags.map(access_atom).join(", ")}]`
      : "",
    owner = tenant ? "owner: [account: :current]" : "",
    requirement = [access, owner].filter(Boolean).join(", ");
  switch (true) {
    case !hasAuth:
      return ":public";
    case requirement === "":
      return ":user";
    default:
      return requirement;
  }
};

/** A route header's action name: "create(conn, post_list) when ..." -> "create" */
const action_name = (header: string) => header.split("(")[0].trim();

/** The @spec and @auth an action declares once, above its first clause */
const action_declaration = (action: string, auth: string) =>
  `@spec ${action}(Plug.Conn.t(), map() | list()) :: action_result()\n@auth ${auth}\n`;

/** Only an action's first clause declares it; routed_index is private, so it declares nothing */
const declares = (headers: string[], index: number) => {
  const action = action_name(headers[index]);
  return (
    action !== "routed_index" &&
    headers.findIndex((h) => action_name(h) === action) === index
  );
};

const route_data = [
  show_routes,
  index_routes,
  create_routes,
  update_routes,
  delete_routes,
].flat();

const gen_routes = (
  requested_routes: string[],
  route_data: ImmRoute[],
  gen_ref_data: StringOnlyMap,
  { auth }: { auth: string },
) => {
  log({ level: 7 }, "Requested Routes: ", requested_routes);
  const route_data_computed: { [key: string]: string } = route_data.reduce(
    (acc, route) => {
      return { ...acc, [route.header(gen_ref_data)]: route.fn(gen_ref_data) };
    },
    {},
  );
  log({ level: 7 }, "Route Data Computed: ", route_data_computed);
  return requested_routes
    .map((header, index) => {
      const route = route_data_computed[header] || custom_route.fn({ header }),
        declaration = declares(requested_routes, index)
          ? action_declaration(action_name(header), auth)
          : "";
      log({ level: 7 }, "Header: ", header);
      return declaration + route.replace(/^\s*\n/, "");
    })
    .map((route) =>
      mark(
        { str: route, type: "CONTROLLER", entity: gen_ref_data.genName },
        "EX" as CommentType,
      ),
    )
    .join("\n\n");
};

const gen_phx_controller = async (
  generator: ImmutableGenerator,
  _typeDict: any,
) => {
  const { AppData, generate, name: genNames, tenant } = generator,
    { AppNameCamel } = AppData,
    { WebDir, WebLib, WebModule } = generator.target,
    { http_controller, context } = generate,
    {
      singleSnake: genName,
      singleUpperCamel: camelName,
      pluralSnake,
    } = genNames,
    { name, routes, auth_tags } = http_controller as ImmutableController,
    { name: contextName } = context as ImmutableContext,
    controllerPath = join(WebDir || "", `/lib/${WebLib}/controllers/`),
    snakeController = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(),
    dict: StringOnlyMap = {
      camelName: camelName || "",
      genName,
      context: contextName,
      pluralNameSnake: pluralSnake || "",
      AppNameCamel: AppNameCamel || "",
      WebModule,
      camelUpperName: camelName || "",
    },
    auth = auth_declaration({
      hasAuth: has_auth_app(AppData),
      tags: auth_tags,
      tenant,
    }),
    _logged = log(
      { level: 7 },
      "Generating controller: ",
      name,
      snakeController,
      dict,
    ),
    content = `
defmodule ${WebModule}.${name} do
@moduledoc """
JSON endpoints for ${pluralSnake}: index, create, show, update and delete, one or many.

## Examples

    GET /api/${genName}
    POST /api/${genName}
"""
use ${WebModule}, :controller
use ImmSpecNSwag.DeclareAuth
plug ${AppNameCamel}.Plugs.ListAsJSON
plug ${AppNameCamel}.Plugs.ValidateBinaryId, fallback: ${WebModule}.FallbackController
${auth_plug(auth_tags)}
alias ${AppNameCamel}.Utils.Paginate

alias ${AppNameCamel}.${camelName}
alias ${AppNameCamel}.${contextName}

action_fallback ${WebModule}.FallbackController

alias ${WebModule}.FallbackController

@typedoc "Each action renders its JSON view (see its response types) or hands an error to the fallback."
@type action_result :: Plug.Conn.t() | FallbackController.result()

${action_declaration("index", auth)}def index(conn, params) do
    {entity_queries, page_queries} = Paginate.split_page_opts(params)
    routed_index(conn, entity_queries, page_queries)
end

${gen_routes(routes, route_data, dict, { auth })}

end
`;

  return generateFile(
    {
      dir: controllerPath,
      filename: `${snakeController}.ex`,
      content,
    },
    "gen_phx_controller",
  );
};

interface ImmRoute {
  id?: string;
  fn: (args: StringOnlyMap) => string;
  header: (args: StringOnlyMap) => string;
}
export { auth_declaration, auth_plug, gen_json_handler, gen_phx_controller };
export type { ImmRoute };
