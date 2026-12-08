/**
 * Routes an entity's live stream: GET /sse/<entity> to `<Entity>Live.SSE`. The first live entity
 * also adds the :sse pipeline, which takes the token from ?token= (EventSource cannot send
 * headers) and, once the auth app exists, signs the user in as the :api pipeline does.
 *
 * @module injectors/gen_phoenix/inject_live_router
 * @example
 * ```ts
 * import { inject_live_router } from "@/injectors/gen_phoenix/inject_live_router";
 * await inject_live_router(generator);
 * ```
 */
import path from "path";
import { inject_file, InjectType, Injection } from "../index";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { has_auth_app } from "@/composite/add_auth";

const SSE_SCOPE = /^  scope "\/sse", [\w.]+ do\n\s*pipe_through[\s(]{1,3}:sse\)?(?=\s*\n)/m;
const API_SCOPE = /^  scope "\/api", [\w.]+ do\n/m;

// The :sse pipeline, its token plug and its scope, before the /api scope
const sse_pipeline = (WebModule: string, signIn: boolean) => `  pipeline :sse do
    plug(:sse_token)${signIn ? `\n    plug(${WebModule}.Plugs.ApiAuth)` : ""}
  end

  # EventSource cannot send headers: a live stream's token comes as ?token=
  defp sse_token(conn, _opts) do
    case fetch_query_params(conn).query_params do
      %{"token" => token} -> put_req_header(conn, "authorization", "Bearer " <> token)
      _params -> conn
    end
  end

  scope "/sse", ${WebModule} do
    pipe_through(:sse)
  end

`;

const inject_live_router = async (generator: ImmutableGenerator) => {
  const { name, target, AppData } = generator,
    { WebDir, WebLib, WebModule, Api } = target,
    { singleSnake, singleUpperCamel } = name,
    file = path.join(WebDir || ".", `lib/${WebLib}/router.ex`),
    route = `\n    get("/${singleSnake}", ${singleUpperCamel}Live.SSE, [])`,
    routed = new RegExp(`get[\\s(]+"/${singleSnake}",\\s*${singleUpperCamel}Live\\.SSE\\b`),
    withPipeline = (content: string) =>
      SSE_SCOPE.test(content)
        ? content
        : content.replace(
            API_SCOPE,
            (match) => sse_pipeline(WebModule, Api === "web" && has_auth_app(AppData)) + match,
          ),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        API_SCOPE,
        (content: string) =>
          routed.test(content)
            ? content
            : withPipeline(content).replace(SSE_SCOPE, (match) => `${match}${route}`),
      ],
    ];

  return inject_file({ file, injections }, "inject_live_router");
};

export { inject_live_router, SSE_SCOPE };
