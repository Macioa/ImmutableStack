/**
 * Hooks auth steps into the core app's custom compiler mix task.
 *
 * @module injectors/add_auth/add_auth_custom_compiler
 * @example
 * ```ts
 * import { add_auth_custom_compiler } from "@/injectors/add_auth/add_auth_custom_compiler";
 * add_auth_custom_compiler(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";

const BUILD_UIS_OR_PRE_PRIV_PRUNING_RUN_HEAD = /(defp build_uis|def run)\(_args\) do/;

const add_auth_custom_compiler = async ({ AppDir, AppNameSnake }: ApiAppData) => {
  const file = join(AppDir || "", `${AppNameSnake}/lib/mix/tasks/custom_compiler.ex`),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        BUILD_UIS_OR_PRE_PRIV_PRUNING_RUN_HEAD,
        (content: string) => {
          if (content.includes("Mix.env() == :test")) return content;

          return content.replace(
            /(defp build_uis|def run)\(_args\) do\n([\s\S]*?)\n  end/m,
            (_match, head, body) => {
              const indentedBody = body
                .split("\n")
                .map((line: string) => (line.length ? `  ${line}` : line))
                .join("\n");

              return `${head}(_args) do
    if Mix.env() == :test do
      IO.puts("Skipping custom compiler steps in test environment")
      {:ok, []}
    else
${indentedBody}
    end
  end`;
            },
          );
        },
      ],
    ];

  return inject_file({ file, injections }, "add_auth_custom_compiler");
};

export { add_auth_custom_compiler };
