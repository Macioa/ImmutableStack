/**
 * Writes components/pager.tsx, the pager every entity's list demo shares: previous, "Page x of y"
 * with the total, next. Written once per project, like the demo styles.
 *
 * @module generators/gen_react/demo_components/gen_demo_pager
 * @example
 * ```ts
 * import { gen_demo_pager } from "@/generators/gen_react/demo_components/gen_demo_pager";
 * gen_demo_pager(appData);
 * ```
 */
import { generateFile } from "@/generators/gen_react";
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";

const gen_demo_pager = ({ LibDir }: AppData) => {
  const filename = "pager.tsx",
    dir = join(LibDir, "lib/typescript/components"),
    content = `/**
 * The pager every list demo shares: previous, "Page x of y" with the total, next. Renders nothing
 * for a list that fits on one page.
 *
 * @module components/pager
 * @example
 * \`\`\`tsx
 * import { Pager } from "../pager";
 * <Pager page={page} label="Books" onPage={(pageNumber) => requestBooks(dispatch, { page: pageNumber })} />;
 * \`\`\`
 */
import type { PageMeta } from "../requests";
import { hasNext, hasPages, hasPrev } from "../utils/page";
import "./styles.css";

type PagerProps = { page: PageMeta | null; label: string; onPage: (pageNumber: number) => void };

export const Pager = ({ page, label, onPage }: PagerProps) =>
  hasPages(page) ? (
    <div className="section-row">
      <button
        type="button"
        className="icon-btn"
        aria-label="Previous page"
        disabled={!hasPrev(page)}
        onClick={() => onPage(page.page_number - 1)}
      >
        ‹
      </button>
      <span className="muted">
        Page {page.page_number} of {page.total_pages} · {page.total_entries} {label}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Next page"
        disabled={!hasNext(page)}
        onClick={() => onPage(page.page_number + 1)}
      >
        ›
      </button>
    </div>
  ) : null;
`;
  return generateFile({ filename, dir, content });
};

export { gen_demo_pager };
