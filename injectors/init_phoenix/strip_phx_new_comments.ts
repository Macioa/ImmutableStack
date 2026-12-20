/**
 * Removes the comments phx.new writes into the files init keeps: the how-to notes in its modules and
 * mix.exs files, and the SSL, release and umbrella notes in its config. Comments that say what a
 * setting does stay, and so do the IMMUTABLE markers. It runs last, since earlier injectors use
 * some of the comments to find their place.
 *
 * Docs are left alone, though their headings also start with #: the content is split on heredocs.
 *
 * @module injectors/init_phoenix/strip_phx_new_comments
 * @example
 * ```ts
 * import { strip_phx_new_comments } from "@/injectors/init_phoenix/strip_phx_new_comments";
 * await strip_phx_new_comments(appData);
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { join } from "../../utils/path";
import { rewrite_if_exists } from "../shared/whole_file";

const HEREDOC = '"""';
const COMMENT_LINE = /^[ \t]*#(?! \*\*).*\r?\n/gm;
const CONFIG_HOW_TO =
  /^[ \t]*# (?:## (?:SSL Support|Using releases)|This file is responsible for configuring your umbrella).*\n(?:[ \t]*#.*\n)+/gm;

const withoutCommentLinesOutsideHeredocs = (content: string) =>
  content
    .split(HEREDOC)
    .map((part, i) => (i % 2 ? part : part.replace(COMMENT_LINE, "")))
    .join(HEREDOC);

const withoutConfigHowTo = (content: string) => content.replace(CONFIG_HOW_TO, "");

const phxNewModules = ({ UmbrellaDir, LibDir, WebDir, AppNameSnake }: AppData) => {
  const web = join(WebDir, "lib", `${AppNameSnake}_web`);
  return [
    join(UmbrellaDir, "mix.exs"),
    join(LibDir, "mix.exs"),
    join(LibDir, "lib", AppNameSnake, "application.ex"),
    join(WebDir, "mix.exs"),
    join(WebDir, "test", "support", "conn_case.ex"),
    `${web}.ex`,
    ...[
      "application.ex",
      "endpoint.ex",
      "router.ex",
      "telemetry.ex",
      "controllers/error_json.ex",
    ].map((file) => join(web, file)),
  ];
};

const phxNewConfigs = ({ UmbrellaDir }: AppData) =>
  ["config.exs", "runtime.exs", "dev/config.exs"].map((file) => join(UmbrellaDir, "config", file));

const strip_phx_new_comments = (appData: AppData) =>
  Promise.all([
    ...phxNewModules(appData).map((file) =>
      rewrite_if_exists(file, withoutCommentLinesOutsideHeredocs, "strip_phx_new_comments"),
    ),
    ...phxNewConfigs(appData).map((file) =>
      rewrite_if_exists(file, withoutConfigHowTo, "strip_phx_new_comments"),
    ),
  ]);

export { strip_phx_new_comments };
