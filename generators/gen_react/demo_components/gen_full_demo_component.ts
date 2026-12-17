/**
 * Writes the React demo component that combines list (with the shared pager), show and create for an entity.
 *
 * @module generators/gen_react/demo_components/gen_full_demo_component
 * @example
 * ```ts
 * import { gen_full_demo_component } from "@/generators/gen_react/demo_components/gen_full_demo_component";
 * await gen_full_demo_component(generator, genTypes);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/gen_react";

/**
 * With liveRequests: the list comes from the live stream (mount, then every push), like a LiveView.
 * Changes still go through REST when the genfile has requests; without them the demo only reads.
 */
const live_content = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel } = name,
    hook = generate.liveRequests?.name || `use${singleUpperCamel}Live`,
    rest = !!generate.requests;

  return `/**
 * Demo page for ${singleUpperCamel}: ${rest ? "create, list, show and delete" : "list and show"}, kept live by server pushes.
 *
 * @module components/${singleLowerCamel}
 * @example
 * \`\`\`tsx
 * import { ${singleUpperCamel}Demo } from "./components/${singleLowerCamel}";
 * <${singleUpperCamel}Demo />;
 * \`\`\`
 */
import ${rest ? "React, " : ""}{ useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} as ${singleUpperCamel}T } from "../../state/${singleUpperCamel}";
import { select${singleUpperCamel}, select${pluralUpperCamel}, set${singleUpperCamel} } from "../../state/${singleUpperCamel}";
${
  rest
    ? `import { create${singleUpperCamel}, delete${singleUpperCamel} } from "../../requests/${singleUpperCamel}";
`
    : ""
}import { ${hook} } from "../../requests/${singleUpperCamel}Live";
${
  rest
    ? `import { Create${singleUpperCamel} } from "./create";
`
    : ""
}import { ${pluralUpperCamel} } from "./list";
import { ${singleUpperCamel} } from "./show";
${
  rest
    ? `import { preventDefault, useRequestError } from "../../utils/run";
`
    : ""
}import "../styles.css";

export const ${singleUpperCamel}Demo = () => {
  const dispatch = useDispatch<Dispatch>(),
    ${singleLowerCamel} = useSelector(select${singleUpperCamel}),
    ${pluralLowerCamel} = useSelector(select${pluralUpperCamel}),
    connected = ${hook}(dispatch),
    onSelect = useCallback((t: ${singleUpperCamel}T) => dispatch(set${singleUpperCamel}(t)), [dispatch])${
      rest
        ? `,
    [error, run] = useRequestError(),
    onCreate = (
      e: React.FormEvent<HTMLFormElement>,
      f: ${singleUpperCamel}T | null,
      d: Dispatch,
    ) => {
      preventDefault(e);
      if (f) run(create${singleUpperCamel}(f, d));
    },
    onDelete = useCallback(
      ({ id }: ${singleUpperCamel}T) => run(delete${singleUpperCamel}(String(id), dispatch)),
      [dispatch, run],
    )`
        : ""
    };

  return (
    <div className="demo-grid">
      ${rest ? `<Create${singleUpperCamel} onSubmit={onCreate} />` : ""}
      <div className="demo-column">
        <h3 className="section-label">Selected ${singleUpperCamel}</h3>
        <${singleUpperCamel} ${singleLowerCamel}={${singleLowerCamel}} />
        <div className="section-row">
          <h3 className="section-label">
            All ${pluralUpperCamel} <span className="muted">{connected ? "live" : "connecting…"}</span>
          </h3>
        </div>
        ${rest ? `{error && <p className="error-text">{error}</p>}` : ""}
        <${pluralUpperCamel}
          ${pluralLowerCamel}={${pluralLowerCamel}}
          onSelect={onSelect}${
            rest
              ? `
          onDelete={onDelete}`
              : ""
          }
        />
      </div>
    </div>
  );
};
`;
};

const gen_full_demo_component = async (generator: ImmutableGenerator, _genTypes: GenTypes) => {
  const { name, AppData } = generator,
    { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel } = name,
    { LibDir } = AppData,
    filedir = join(LibDir || "", `lib/typescript/components/${singleLowerCamel}/`),
    content = `/**
 * Demo page for ${singleUpperCamel}: create, list, show and delete.
 *
 * @module components/${singleLowerCamel}
 * @example
 * \`\`\`tsx
 * import { ${singleUpperCamel}Demo } from "./components/${singleLowerCamel}";
 * <${singleUpperCamel}Demo />;
 * \`\`\`
 */
import type React from "react";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} as ${singleUpperCamel}T } from "../../state/${singleUpperCamel}";
import { select${singleUpperCamel}, select${pluralUpperCamel}, select${pluralUpperCamel}Page, set${singleUpperCamel} } from "../../state/${singleUpperCamel}";
import { create${singleUpperCamel}, delete${singleUpperCamel}, request${pluralUpperCamel} } from "../../requests/${singleUpperCamel}";
import { isLoading } from "../../requests";
import type { GenericAppState } from "../../requests";
import { Create${singleUpperCamel} } from "./create";
import { ${pluralUpperCamel} } from "./list";
import { Pager } from "../pager";
import { ${singleUpperCamel} } from "./show";
import { preventDefault, useRequestError } from "../../utils/run";
import "../styles.css";

export const ${singleUpperCamel}Demo = () => {
  const dispatch = useDispatch<Dispatch>(),
    ${singleLowerCamel} = useSelector(select${singleUpperCamel}),
    ${pluralLowerCamel} = useSelector(select${pluralUpperCamel}),
    page = useSelector(select${pluralUpperCamel}Page),
    currentPage = page ? { page: page.page_number } : undefined,
    loading = useSelector((s: GenericAppState) =>
      isLoading(s, "fetch${pluralUpperCamel}"),
    ),
    [error, runRequest] = useRequestError(),
    run = (request: Promise<unknown>) =>
      runRequest(request.then(() => request${pluralUpperCamel}(dispatch, currentPage))),
    onPage = (pageNumber: number) => runRequest(request${pluralUpperCamel}(dispatch, { page: pageNumber })),
    onCreate = (
      e: React.FormEvent<HTMLFormElement>,
      f: ${singleUpperCamel}T | null,
      d: Dispatch,
    ) => {
      preventDefault(e);
      if (f) run(create${singleUpperCamel}(f, d));
    },
    onDelete = ({ id }: ${singleUpperCamel}T) => run(delete${singleUpperCamel}(String(id), dispatch));

  return (
    <div className="demo-grid">
      <Create${singleUpperCamel} onSubmit={onCreate} />
      <div className="demo-column">
        <h3 className="section-label">Selected ${singleUpperCamel}</h3>
        <${singleUpperCamel} ${singleLowerCamel}={${singleLowerCamel}} />
        <div className="section-row">
          <h3 className="section-label">
            All ${pluralUpperCamel} {loading && <span className="muted">loading…</span>}
          </h3>
          <button
            type="button"
            className="icon-btn"
            aria-label="Reload ${pluralUpperCamel}"
            onClick={() => run(Promise.resolve())}
          >
            ↻
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        <${pluralUpperCamel}
          ${pluralLowerCamel}={${pluralLowerCamel}}
          effect={(d) =>
            runRequest(request${pluralUpperCamel}(d))
          }
          onSelect={(t) => dispatch(set${singleUpperCamel}(t))}
          onDelete={onDelete}
        />
        <Pager page={page} label="${pluralUpperCamel}" onPage={onPage} />
      </div>
    </div>
  );
};
`;

  return generateFile(
    {
      dir: filedir,
      filename: `index.tsx`,
      content: generator.generate.liveRequests ? live_content(generator) : content,
    },
    "gen_full_demo_component",
  );
};

export { gen_full_demo_component };
