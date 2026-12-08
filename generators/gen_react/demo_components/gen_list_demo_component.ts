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
import { memo, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} as ${singleUpperCamel}T } from "../../state/${singleUpperCamel}";
import { detailsOf, titleOf } from "../../utils/display";
import "../styles.css";

interface ${singleUpperCamel}Props {
  ${pluralLowerCamel}?: ${singleUpperCamel}T[];
  effect?: (d: Dispatch) => void;
  onSelect?: (${singleLowerCamel}: ${singleUpperCamel}T) => void;
  onDelete?: (${singleLowerCamel}: ${singleUpperCamel}T) => void;
}

interface ${singleUpperCamel}RowProps {
  ${singleLowerCamel}: ${singleUpperCamel}T;
  onSelect?: (${singleLowerCamel}: ${singleUpperCamel}T) => void;
  onDelete?: (${singleLowerCamel}: ${singleUpperCamel}T) => void;
}

const ${singleUpperCamel}Row = memo(function ${singleUpperCamel}Row({ ${singleLowerCamel}, onSelect, onDelete }: ${singleUpperCamel}RowProps) {
  const title = titleOf(${singleLowerCamel});
  return (
    <li className="styled-list-item">
      <button type="button" className="list-item-main" onClick={() => onSelect?.(${singleLowerCamel})}>
        <span className="list-item-title">{title}</span>
        <span className="muted">{detailsOf(${singleLowerCamel})}</span>
      </button>
      {onDelete && (
        <button
          type="button"
          className="icon-btn"
          aria-label={\`Delete \${title}\`}
          onClick={() => onDelete(${singleLowerCamel})}
        >
          ×
        </button>
      )}
    </li>
  );
});

export const ${pluralUpperCamel}Render = ({ ${pluralLowerCamel}, onSelect, onDelete }: ${singleUpperCamel}Props) =>
  ${pluralLowerCamel}?.length ? (
    <ul className="styled-list">
      {${pluralLowerCamel}.map((${singleLowerCamel}) => (
        <${singleUpperCamel}Row
          key={\`${singleLowerCamel}-\${${singleLowerCamel}.id}\`}
          ${singleLowerCamel}={${singleLowerCamel}}
          onSelect={onSelect}
          onDelete={onDelete}
        />
      ))}
    </ul>
  ) : (
    <p className="muted">No ${pluralUpperCamel} yet</p>
  );

export const ${pluralUpperCamel} = ({ ${pluralLowerCamel}, effect, onSelect, onDelete }: ${singleUpperCamel}Props) => {
  const dispatch = useDispatch(),
    [mountEffect] = useState(() => effect);

  useEffect(() => {
    mountEffect?.(dispatch as Dispatch);
  }, [dispatch, mountEffect]);

  return <${pluralUpperCamel}Render ${pluralLowerCamel}={${pluralLowerCamel}} onSelect={onSelect} onDelete={onDelete} />;
};
`;

  return generateFile({ dir: filedir, filename: `list.tsx`, content }, "gen_list_demo_component");
};

export { gen_list_demo_component };
