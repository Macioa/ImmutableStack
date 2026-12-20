/**
 * Adds a generated resource's routes to the web router.
 *
 * @module injectors/gen_phoenix/inject_router
 * @example
 * ```ts
 * import { inject_router } from "@/injectors/gen_phoenix/inject_router";
 * inject_router(generator);
 * ```
 */
import path from "path";
import { inject_file, InjectType, Injection } from "../index";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { API_SCOPE } from "../shared/router_scopes";

const inject_router = async (generator: ImmutableGenerator) => {
  const { generate, name, target } = generator || {},
    { WebDir, WebLib } = target,
    { singleSnake: resource } = name || {},
    { http_controller } = generate || {},
    { name: controller } = http_controller || {},
    file = path.join(WebDir || ".", `lib/${WebLib}/router.ex`),
    alreadyRoutedEvenIfFormatterAddedParens = new RegExp(
      `resources[\\s(]+"/${resource}",\\s*${controller}\\b`,
    ),
    routes =
      `\nresources "/${resource}", ${controller}, except: [:new, :edit]` +
      `\nput "/${resource}", ${controller}, :update` +
      `\ndelete "/${resource}", ${controller}, :delete`,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        API_SCOPE,
        (content: string) =>
          alreadyRoutedEvenIfFormatterAddedParens.test(content)
            ? content
            : content.replace(API_SCOPE, (match) => `${match}${routes}`),
      ],
    ];

  return inject_file({ file, injections }, "inject_router");
};

export { inject_router };
