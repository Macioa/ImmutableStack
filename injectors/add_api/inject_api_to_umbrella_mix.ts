/**
 * Adds a new API app to the apps and applications lists of the umbrella mix.exs.
 *
 * @module injectors/add_api/inject_api_to_umbrella_mix
 * @example
 * ```ts
 * import { inject_api_to_umbrella_mix } from "@/injectors/add_api/inject_api_to_umbrella_mix";
 * inject_api_to_umbrella_mix(apiAppData);
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ApiAppData } from "../../generators/add_api";

/** The entries of a mix.exs list, with `entry` added at the end */
const listWith = (apps: string, entry: string) => [
  ...apps
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s),
  entry,
];

const withApp = (content: string, apps: string, apiAppName: string) =>
  apps.includes(`:${apiAppName}`)
    ? content
    : content.replace(
        /apps:\s*\[([^\]]*)\]/,
        `apps: [${listWith(apps, `:${apiAppName}`).join(", ")}]`,
      );

const withApplication = (content: string, apps: string, apiAppName: string) =>
  apps.includes(`${apiAppName}:`)
    ? content
    : content.replace(
        /applications:\s*\[([^\]]*)\]/,
        `applications: [${listWith(apps, `${apiAppName}: :permanent`).join(", ")}]`,
      );

const inject_api_to_umbrella_mix = async ({
  UmbrellaDir,
  AppNameSnake,
  ApiNameSnake,
}: ApiAppData) => {
  const file = path.join(UmbrellaDir, "mix.exs"),
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /apps:\s*\[([^\]]*)\]/,
        (content: string) => {
          const match = content.match(/apps:\s*\[([^\]]*)\]/);
          if (!match) return content;
          return withApp(content, match[1], apiAppName);
        },
      ],
      [
        InjectType.REPLACE,
        /applications:\s*\[([^\]]*)\]/,
        (content: string) => {
          const match = content.match(/applications:\s*\[([^\]]*)\]/);
          if (!match) return content;
          return withApplication(content, match[1], apiAppName);
        },
      ],
    ];

  return inject_file({ file, injections }, "inject_api_to_umbrella_mix");
};

export { inject_api_to_umbrella_mix };
