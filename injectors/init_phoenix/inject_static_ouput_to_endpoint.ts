/**
 * Sets the root Plug.Static `only` list in the web endpoint and adds a Plug.Static before it that serves a UI's built assets under /<ui>.
 *
 * @module injectors/init_phoenix/inject_static_ouput_to_endpoint
 * @example
 * ```ts
 * import { inject_static_output_to_endpoint } from "@/injectors/init_phoenix/inject_static_ouput_to_endpoint";
 * await inject_static_output_to_endpoint(appData, "ui", "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

/** The root Plug.Static, which raises in dev (raise_on_missing_only) for folders outside its `only` list
 */
const rootStaticPlug = (AppNameSnake: string) =>
  new RegExp(
    `plug\\(Plug\\.Static,\\s*\\n\\s*at:\\s*"\\/",\\s*\\n\\s*from:\\s*:${AppNameSnake}_web,`,
  );

/** UI plugs go before the root plug, so /<ui> requests are served before the root plug can raise
 */
const uiStaticPlug = (AppNameSnake: string, uiName: string): Injection => [
  InjectType.BEFORE,
  rootStaticPlug(AppNameSnake),
  `# Serve ${uiName} assets from subdirectory\n  plug(Plug.Static,\n    at: "/${uiName}",\n    from: {:${AppNameSnake}_web, "priv/static/${uiName}"},\n    brotli: true,\n    gzip: false\n  )\n\n  `,
];

const inject_static_output_to_endpoint = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
  webName: string = "web",
) => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir, `lib/${AppNameSnake}_web/endpoint.ex`),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /(?<=plug\(Plug\.Static,[^)]*\sonly:\s)[^,\n]*/s,
        `~w(assets fonts images js css vite.svg index.html)`,
      ],
      uiStaticPlug(AppNameSnake, uiName),
    ],
    formatFirstSoPlugStaticHasFormatterParens = true;

  return inject_file(
    { file, injections, formatFirst: formatFirstSoPlugStaticHasFormatterParens },
    "inject_static_output_to_endpoint",
  );
};

export { inject_static_output_to_endpoint, uiStaticPlug, rootStaticPlug };
