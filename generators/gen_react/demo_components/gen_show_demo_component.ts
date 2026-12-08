/**
 * Writes the React show demo component for an entity.
 *
 * @module generators/gen_react/demo_components/gen_show_demo_component
 * @example
 * ```ts
 * import { gen_show_demo_component } from "@/generators/gen_react/demo_components/gen_show_demo_component";
 * await gen_show_demo_component(generator, genTypes);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/gen_react";

const createProperty = (name: string, singleLowerCamel: string) => {
  return `\${${singleLowerCamel}?.${name}}`;
};

const gen_show_demo_component = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel, singleLowerCamel } = name,
    { LibDir } = AppData,
    sourceType = genTypes.TsType || genTypes.ImmutableGlobal,
    source = sourceType?.ts || {},
    filedir = join(LibDir || "", `lib/typescript/components/${singleLowerCamel}/`),
    _properties = Object.keys(source || {})
      .map((k) => {
        return createProperty(k, singleLowerCamel);
      })
      .join(" "),
    content = `/**
 * Demo view of one ${singleUpperCamel}.
 *
 * @module components/${singleLowerCamel}/show
 * @example
 * \`\`\`tsx
 * import { ${singleUpperCamel} } from "./components/${singleLowerCamel}/show";
 * <${singleUpperCamel} ${singleLowerCamel}={item} />;
 * \`\`\`
 */
import { useEffect } from "react";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} as ${singleUpperCamel}T } from "../../state/${singleUpperCamel}";
import "../styles.css";

interface ${singleUpperCamel}Props {
  ${singleLowerCamel}?: ${singleUpperCamel}T | null;
  effect?: (d: Dispatch) => void;
}

// Maps and lists read as JSON, everything else as text
const display = (value: unknown) =>
  typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);

export const ${singleUpperCamel}Render = ({ ${singleLowerCamel} }: ${singleUpperCamel}Props) => {
  if (!${singleLowerCamel}) return null;

  return (
    <dl className="field-list">
      {Object.entries(${singleLowerCamel}).map(([key, value]) => (
        <div className="field-row" key={key}>
          <dt>{key}</dt>
          <dd>{display(value)}</dd>
        </div>
      ))}
    </dl>
  );
};

export const ${singleUpperCamel} = (props: ${singleUpperCamel}Props) => {
  const { ${singleLowerCamel}, effect } = props,
    dispatch = useDispatch();

  useEffect(() => {
    if (effect) effect(dispatch as Dispatch);
  }, [dispatch, effect]);

  return ${singleLowerCamel} ? (
    <${singleUpperCamel}Render ${singleLowerCamel}={${singleLowerCamel}} />
  ) : (
    <p className="muted">No ${singleUpperCamel} selected</p>
  );
};
`;

  return generateFile({ dir: filedir, filename: `show.tsx`, content }, "gen_show_demo_component");
};

export { gen_show_demo_component };
