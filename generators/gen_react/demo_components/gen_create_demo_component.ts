/**
 * Writes the React create form demo component for an entity. Each field gets the input for its
 * Elixir type (number, checkbox, date, time, datetime, JSON, comma list), and the form turns the
 * input values into the entity's types when it submits.
 *
 * @module generators/gen_react/demo_components/gen_create_demo_component
 * @example
 * ```ts
 * import { gen_create_demo_component } from "@/generators/gen_react/demo_components/gen_create_demo_component";
 * await gen_create_demo_component(generator, genTypes);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/gen_react";
import { arrayInner } from "@/readers/genfile/typedict";
import { StringOnlyMap } from "@/utils/map";

type FieldInput = { tag: "input" | "textarea"; type: string; kind: string; step?: string };

const NUMERIC = ["integer", "id", "float", "decimal"];

const listInput = (inner: string): FieldInput => ({
  tag: "input",
  type: "text",
  kind: NUMERIC.includes(inner) ? "number_list" : "list",
});

const inputForExType = (exType: string): FieldInput => {
  const inner = arrayInner(exType);
  if (inner) return listInput(inner);
  switch (exType) {
    case "integer":
    case "id":
      return { tag: "input", type: "number", kind: "number", step: "1" };
    case "float":
    case "decimal":
      return { tag: "input", type: "number", kind: "number", step: "any" };
    case "boolean":
      return { tag: "input", type: "checkbox", kind: "boolean" };
    case "date":
      return { tag: "input", type: "date", kind: "text" };
    case "time":
      return { tag: "input", type: "time", kind: "time", step: "1" };
    case "naive_datetime":
    case "utc_datetime":
      return { tag: "input", type: "datetime-local", kind: "datetime", step: "1" };
    case "map":
    case "json":
      return { tag: "textarea", type: "", kind: "json" };
    case "text":
      return { tag: "textarea", type: "", kind: "text" };
    default:
      return { tag: "input", type: "text", kind: "text" };
  }
};

const inputAttrs = (name: string, { tag, type, step }: FieldInput) => {
  const typeAttr = tag === "input" ? `\n        type="${type}"` : "",
    stepAttr = step ? `\n        step="${step}"` : "",
    valueAttr =
      type === "checkbox" ? `checked={!!fields.${name}}` : `value={String(fields.${name} ?? "")}`;
  return `${typeAttr}${stepAttr}\n        ${valueAttr}`;
};

const createPropertyField = (name: string, input: FieldInput, singleLowerCamel: string) => `
      <label htmlFor="${singleLowerCamel}-${name}">${name}</label>
      <${input.tag}
        id="${singleLowerCamel}-${name}"
        name="${name}"${inputAttrs(name, input)}
        onChange={onChange}
      />`;

const gen_create_demo_component = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel, singleLowerCamel } = name,
    { LibDir } = AppData,
    sourceType = genTypes.TsType || genTypes.ImmutableGlobal,
    source = (sourceType?.ex || {}) as StringOnlyMap,
    inputs = Object.keys(source).map((k): [string, FieldInput] => [k, inputForExType(source[k])]),
    filedir = join(LibDir || "", `lib/typescript/components/${singleLowerCamel}/`),
    propertyFields = inputs
      .map(([k, input]) => createPropertyField(k, input, singleLowerCamel))
      .join("\n"),
    kinds = inputs.map(([k, input]) => `  ${k}: "${input.kind}",`).join("\n"),
    content = `/**
 * Demo form that creates a ${singleUpperCamel}.
 *
 * @module components/${singleLowerCamel}/create
 * @example
 * \`\`\`tsx
 * import { Create${singleUpperCamel} } from "./components/${singleLowerCamel}/create";
 * <Create${singleUpperCamel} onSubmit={save} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} as ${singleUpperCamel}T } from "../../state/${singleUpperCamel}";
import type { FieldKinds, Fields } from "../../utils/form";
import { fieldSetter, formPayload } from "../../utils/form";
import "../styles.css";

interface CreateProps {
  onSubmit?: (
    e: React.FormEvent<HTMLFormElement>,
    f: ${singleUpperCamel}T | null,
    d: Dispatch
  ) => void;
  submitText?: string;
}

const ${singleUpperCamel}_KINDS: FieldKinds = {
${kinds}
};

export const ${singleUpperCamel}Form = ({ onSubmit, submitText }: CreateProps) => {
  const dispatch = useDispatch(),
    [fields, setFields] = useState<Fields>({}),
    onChange = fieldSetter(setFields);

  return (
    <form className="form-container"
      onSubmit={(e: React.FormEvent<HTMLFormElement>) =>
        onSubmit?.(e, formPayload<${singleUpperCamel}T>(${singleUpperCamel}_KINDS, fields), dispatch)
      }
    >
      <h4 className="form-title">${singleUpperCamel} Form</h4>

    ${propertyFields}

      <button type="submit" className="form-submit-btn">{submitText || "Submit"}</button>
    </form>
  );
};

export const Create${singleUpperCamel} = ({ onSubmit }: CreateProps) => (
  <${singleUpperCamel}Form onSubmit={onSubmit} submitText="Create a ${singleUpperCamel}" />
);
`;

  return generateFile(
    { dir: filedir, filename: `create.tsx`, content },
    "gen_create_demo_component",
  );
};

export { gen_create_demo_component };
