/**
 * Writes the React create form demo component for an entity.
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
import { StringOnlyMap } from "@/utils/map";

enum JsToInputType {
  string = "text",
  number = "number",
  boolean = "checkbox",
  date = "date",
  email = "email",
  password = "password",
}

const createPropertyField = (name: string, type: string, singleLowerCamel: string) => {
  return `
      <label htmlFor="${singleLowerCamel}-${name}">${name}</label>
      <input
        id="${singleLowerCamel}-${name}"
        type="${JsToInputType[type as keyof typeof JsToInputType] || "text"}"
        name="${name}"
        value={${singleLowerCamel}?.${name} ?? ""}
        onChange={onChange}
      />`;
};

const gen_create_demo_component = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel, singleLowerCamel } = name,
    { LibDir } = AppData,
    sourceType = genTypes.TsType || genTypes.ImmutableGlobal,
    source = sourceType?.ts || {},
    filedir = join(LibDir || "", `lib/typescript/components/${singleLowerCamel}/`),
    propertyFields = Object.keys(source)
      .map((k) => {
        return createPropertyField(k, (source as StringOnlyMap)[k], singleLowerCamel);
      })
      .join("\n"),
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
import "../styles.css";

interface CreateProps {
  onSubmit?: (
    e: React.FormEvent<HTMLFormElement>,
    f: ${singleUpperCamel}T | null,
    d: Dispatch
  ) => void;
  submitText?: string;
}

// Number inputs hand back strings; store numbers so the payload matches the ${singleUpperCamel} type
const fieldValue = ({ type, value }: HTMLInputElement) =>
  type === "number" && value !== "" ? Number(value) : value;

export const ${singleUpperCamel}Form = ({ onSubmit, submitText }: CreateProps) => {
  const dispatch = useDispatch(),
    [${singleLowerCamel}, set${singleUpperCamel}] = useState<${singleUpperCamel}T | null>(null),
    onChange = (e: React.ChangeEvent<HTMLInputElement>) =>
      set${singleUpperCamel}(
        (prev${singleUpperCamel}) =>
          ({ ...prev${singleUpperCamel}, [e.target.name]: fieldValue(e.target) }) as ${singleUpperCamel}T,
      );

  return (
    <form className="form-container"
      onSubmit={(e: React.FormEvent<HTMLFormElement>) =>
        onSubmit && onSubmit(e, ${singleLowerCamel}, dispatch)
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
