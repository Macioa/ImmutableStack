/**
 * Writes the React list demo component for an entity.
 *
 * @module generators/gen_react/demo_components/gen_list_demo_component
 * @example
 * ```ts
 * import { gen_list_demo_component } from "@/generators/gen_react/demo_components/gen_list_demo_component";
 * await gen_list_demo_component(generator, genTypes);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/gen_react";

const gen_list_demo_component = async (generator: ImmutableGenerator, _genTypes: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel } = name,
    { LibDir } = AppData,
    filedir = join(LibDir || "", `lib/typescript/components/${singleLowerCamel}/`),
    content = `/**
 * Demo list of ${pluralUpperCamel} with select and delete.
 *
 * @module components/${singleLowerCamel}/list
 * @example
 * \`\`\`tsx
 * import { ${pluralUpperCamel} } from "./components/${singleLowerCamel}/list";
 * <${pluralUpperCamel} ${pluralLowerCamel}={items} effect={load} />;
 * \`\`\`
 */
import { useEffect } from "react";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} as ${singleUpperCamel}T } from "../../state/${singleUpperCamel}";
import "../styles.css";

interface ${singleUpperCamel}Props {
  ${pluralLowerCamel}?: ${singleUpperCamel}T[];
  effect?: (d: Dispatch) => void;
  onSelect?: (${singleLowerCamel}: ${singleUpperCamel}T) => void;
  onDelete?: (${singleLowerCamel}: ${singleUpperCamel}T) => void;
}

// Maps and lists read as JSON, everything else as text
const display = (value: unknown) =>
  typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);

// The first field titles the row; the rest read as a short summary
const fields = (${singleLowerCamel}: ${singleUpperCamel}T) =>
  Object.entries(${singleLowerCamel}).filter(([key]) => key !== "id");
const titleOf = (${singleLowerCamel}: ${singleUpperCamel}T) => display(fields(${singleLowerCamel})[0]?.[1] ?? ${singleLowerCamel}.id);
const detailsOf = (${singleLowerCamel}: ${singleUpperCamel}T) =>
  fields(${singleLowerCamel})
    .slice(1)
    .map(([key, value]) => \`\${key} \${display(value)}\`)
    .join(" · ");

export const ${pluralUpperCamel}Render = ({ ${pluralLowerCamel}, onSelect, onDelete }: ${singleUpperCamel}Props) =>
  ${pluralLowerCamel}?.length ? (
    <ul className="styled-list">
      {${pluralLowerCamel}.map((${singleLowerCamel}) => (
        <li className="styled-list-item" key={\`${singleLowerCamel}-\${${singleLowerCamel}?.id}\`}>
          <button
            type="button"
            className="list-item-main"
            onClick={() => onSelect?.(${singleLowerCamel})}
          >
            <span className="list-item-title">{titleOf(${singleLowerCamel})}</span>
            <span className="muted">{detailsOf(${singleLowerCamel})}</span>
          </button>
          {onDelete && (
            <button
              type="button"
              className="icon-btn"
              aria-label={\`Delete \${titleOf(${singleLowerCamel})}\`}
              onClick={() => onDelete(${singleLowerCamel})}
            >
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  ) : (
    <p className="muted">No ${pluralUpperCamel} yet</p>
  );

export const ${pluralUpperCamel} = ({ ${pluralLowerCamel}, effect, onSelect, onDelete }: ${singleUpperCamel}Props) => {
  const dispatch = useDispatch(); // Generate a redux dispatch for this component

  useEffect(() => {
    // By passing the effect function through props, we can defer the decision whether this function requests data
    //      or merely renders existing data to the parent component
    if (effect) effect(dispatch as Dispatch);
  }, [dispatch]); // This will fire the effect once on component mount and again if dispatch changes

  return <${pluralUpperCamel}Render ${pluralLowerCamel}={${pluralLowerCamel}} onSelect={onSelect} onDelete={onDelete} />;
};
`;

  return generateFile({ dir: filedir, filename: `list.tsx`, content }, "gen_list_demo_component");
};

export { gen_list_demo_component };
