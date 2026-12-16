/**
 * Writes the umbrella project's .gitattributes and .editorconfig: LF on Windows, Linux and Mac
 * whatever core.autocrlf says (Git for Windows sets it to true), so mix format, oxfmt and the
 * shell scripts see the same files everywhere.
 *
 * @module generators/init_configs/gen_line_endings
 * @example
 * ```ts
 * import { gen_line_endings } from "@/generators/init_configs/gen_line_endings";
 * await gen_line_endings(appData);
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { generateFile } from "../index";

const BINARY = [
  "png",
  "jpg",
  "jpeg",
  "gif",
  "ico",
  "webp",
  "br",
  "gz",
  "zip",
  "woff",
  "woff2",
  "ttf",
];

const gitattributes = `# LF in the repo and in every checkout (Windows, Linux, Mac), whatever core.autocrlf says.
# mix format, oxfmt and the shell scripts all expect LF.
* text=auto eol=lf

# Windows scripts keep CRLF
*.bat text eol=crlf
*.cmd text eol=crlf
*.ps1 text eol=crlf

# Binary: never converted or diffed as text
${BINARY.map((ext) => `*.${ext} binary`).join("\n")}
`;

const editorconfig = `root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
indent_style = space
indent_size = 2
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false

[*.{bat,cmd,ps1}]
end_of_line = crlf
`;

const gen_line_endings = async ({ UmbrellaDir }: AppData) =>
  Promise.all([
    generateFile(
      { dir: UmbrellaDir, filename: ".gitattributes", content: gitattributes },
      "gen_line_endings",
    ),
    generateFile(
      { dir: UmbrellaDir, filename: ".editorconfig", content: editorconfig },
      "gen_line_endings",
    ),
  ]);

export { gen_line_endings, gitattributes };
