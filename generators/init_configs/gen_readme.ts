/**
 * Writes the umbrella project's README.md.
 *
 * @module generators/init_configs/gen_readme
 * @example
 * ```ts
 * import { gen_readme } from "@/generators/init_configs/gen_readme";
 * await gen_readme(appData);
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { generateFile } from "../index";
import { getSetting } from "../../utils/settings";

const gen_readme = async ({ UmbrellaDir, AppNameCamel, AppNameSnake }: AppData) => {
  const gitDomain = await getSetting("gitDom"),
    filename = "README.md",
    content = `# ${AppNameCamel}.Umbrella

Phoenix umbrella application with React frontend.

## Structure

- \`apps/${AppNameSnake}/\` - Domain Lib (Elixir + TS) ([repository](${gitDomain}/${AppNameSnake}_lib.git))
- \`apps/${AppNameSnake}_ui/\` - React/TypeScript frontend ([repository](${gitDomain}/${AppNameSnake}_ui.git))
- \`apps/${AppNameSnake}_web/\` - Phoenix API interface ([repository](${gitDomain}/${AppNameSnake}_web.git))

## Repositories

- [Umbrella Repository](${gitDomain}/${AppNameSnake}_umbrella.git)
- [Lib Repository](${gitDomain}/${AppNameSnake}_lib.git)
- [UI Repository](${gitDomain}/${AppNameSnake}_ui.git)
- [API Repository](${gitDomain}/${AppNameSnake}_web.git)

## Development

\`\`\`bash
mix setup
mix phx.server
\`\`\`

Visit [localhost:4000](http://localhost:4000)

## Formatting

\`\`\`bash
mix format
\`\`\`

## Database

\`\`\`bash
mix ecto.migrate
mix ecto.gen.migration create_table_name
\`\`\`

## Docker

\`\`\`bash
docker-compose up
\`\`\`

---

*Generated with [ImmutableStack](https://www.immutablestack.com)*`;
  let dir = UmbrellaDir || "";

  return generateFile({ filename, dir, content }, "gen_readme");
};

export { gen_readme };
