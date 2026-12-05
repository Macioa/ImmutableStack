import path from "path";
import { inject_file, InjectType, Injection } from "../index";
import { ImmutableGenerator } from "@/commands/immutable_gen";

const inject_router = async (generator: ImmutableGenerator) => {
  const { generate, name, AppData } = generator || {};
  const { AppNameSnake, WebDir } = AppData;
  const { singleSnake: resource } = name || {};
  const { http_controller } = generate || {};
  const { name: controller } = http_controller || {};
  const file = path.join(WebDir || ".", `lib/${AppNameSnake}_web/router.ex`);
  const apiPipe = /pipe_through[\s\(]{1,3}:api\){0,1}/;
  // Regenerating an entity must not route it twice; the formatter may have added parentheses
  const routed = new RegExp(`resources[\\s(]+"/${resource}",\\s*${controller}\\b`);
  const routes =
    `\nresources "/${resource}", ${controller}` +
    `\nput "/${resource}", ${controller}, :update` +
    `\ndelete "/${resource}", ${controller}, :delete`;
  const injections: Injection[] = [
    [
      InjectType.REPLACE,
      apiPipe,
      (content: string) =>
        routed.test(content) ? content : content.replace(apiPipe, (match) => `${match}${routes}`),
    ],
  ];

  return inject_file({ file, injections }, "inject_router");
};

export { inject_router };
