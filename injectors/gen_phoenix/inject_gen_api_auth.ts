/**
 * Lets an add_api app's generated routes require access tags: adds the auth app as its dependency
 * and writes its ApiAuth plug (bearer tokens from the auth app, as the main web app checks them).
 * Only for a genfile with auth_tags whose api is not the main web app, which add_auth already set up.
 *
 * @module injectors/gen_phoenix/inject_gen_api_auth
 * @example
 * ```ts
 * import { inject_gen_api_auth } from "@/injectors/gen_phoenix/inject_gen_api_auth";
 * await inject_gen_api_auth(generator);
 * ```
 */
import path from "path";
import { existsSync } from "fs";
import { inject_file, Injection, InjectType } from "../index";
import { generateFile } from "@/generators/index";
import { api_auth } from "@/generators/add_payments/gen_payments_controller";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";
import { ImmutableGenerator } from "@/commands/immutable_gen";

const inject_gen_api_auth = async ({ AppData, target, generate }: ImmutableGenerator) => {
  const { WebDir, WebLib, WebModule, Api } = target,
    { AppNameSnake } = AppData,
    tags = generate.http_controller?.auth_tags || [],
    mixFile = path.join(WebDir, "mix.exs"),
    plugFile = path.join(WebDir, "lib", WebLib, "plugs", "api_auth.ex"),
    dep = `{:${AppNameSnake}_auth, in_umbrella: true}`,
    coreDep = new RegExp(`(\\{:${AppNameSnake}, in_umbrella: true\\},?\\n)`),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) => (content.includes(dep) ? content : content.replace(coreDep, `$1      ${dep},\n`)),
      ],
    ];

  return !tags.length || Api === "web"
    ? []
    : Promise.all([
        inject_file({ file: mixFile, injections }, "inject_gen_api_auth"),
        existsSync(plugFile)
          ? []
          : generateFile(
              {
                dir: path.dirname(plugFile),
                filename: "api_auth.ex",
                content: api_auth({ Web: WebModule, AuthWeb: AUTH_API.ApiNameCamel }),
              },
              "inject_gen_api_auth",
            ),
      ]);
};

export { inject_gen_api_auth };
