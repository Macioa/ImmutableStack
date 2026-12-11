/**
 * Routes an entity's live stream: GET /sse/<entity> to `<Entity>Live.SSE`, in the /sse scope init
 * writes (added here for projects initialized before it).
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
import { sse_router_block } from "@/injectors/init_phoenix/inject_live_view_to_web";

const SSE_SCOPE = /^  scope "\/sse", [\w.]+ do\n\s*pipe_through[\s(]{1,3}:sse\)?(?=\s*\n)/m;
const API_SCOPE = /^  scope "\/api", [\w.]+ do\n/m;

const inject_live_router = async (generator: ImmutableGenerator) => {
  const { name, target, AppData } = generator,
    { WebDir, WebLib, WebModule, Api: _Api } = target,
    { singleSnake, singleUpperCamel } = name,
    file = path.join(WebDir || ".", `lib/${WebLib}/router.ex`),
    route = `\n    get("/${singleSnake}", ${singleUpperCamel}Live.SSE, [])`,
    routed = new RegExp(`get[\\s(]+"/${singleSnake}",\\s*${singleUpperCamel}Live\\.SSE\\b`),
    withPipeline = (content: string) =>
      SSE_SCOPE.test(content)
        ? content
        : content.replace(
            API_SCOPE,
            (match) =>
              `  ${sse_router_block(WebModule, has_auth_app(AppData))}${match.trimStart()}`,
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
