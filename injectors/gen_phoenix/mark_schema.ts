/**
 * Marks a generated schema file with repair comments.
 *
 * @module injectors/gen_phoenix/mark_schema
 * @example
 * ```ts
 * import { mark_schema } from "@/injectors/gen_phoenix/mark_schema";
 * mark_schema(generator);
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "..";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { CommentType, mark } from "../../repair";

/** phx.gen.schema writes no @moduledoc: give the schema one with an ## Examples section */
const schemaDoc = (str: string) =>
  str.includes("@moduledoc")
    ? str
    : str.replace(
        /^(defmodule (\S+) do\n)/m,
        (_, head, module) =>
          `${head}  @moduledoc """
  The ${module} Ecto schema and its changeset.

  ## Examples

      ${module}.changeset(%${module}{}, attrs)
  """
`,
      );

const mark_schema = async ({ AppData, name }: ImmutableGenerator) => {
  const { LibDir, AppNameSnake } = AppData,
    file = path.join(LibDir || ".", `lib/${AppNameSnake}/${name.singleSnake}.ex`),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /.*/gms,
        (str) => mark({ str: schemaDoc(str), type: "SCHEMA" }, "EX" as CommentType),
      ],
    ];

  return inject_file({ file, injections }, "mark_schema");
};

export { mark_schema };
