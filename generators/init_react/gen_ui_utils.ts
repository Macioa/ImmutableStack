/**
 * Writes the shared TypeScript helpers entity code reuses instead of repeating per entity:
 * utils/props.ts (entity read/write props), utils/form.ts (input values to entity values), utils/display.ts (field text for lists and views),
 * utils/list.ts (immutable batch upserts by id), utils/live.ts (the SSE stream hook), utils/page.ts
 * (paged list checks) and utils/run.ts (request error state).
 *
 * @module generators/init_react/gen_ui_utils
 * @example
 * ```ts
 * import { gen_ui_utils } from "@/generators/init_react/gen_ui_utils";
 * await gen_ui_utils(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

const form = `/**
 * Turns form input values into entity values by each field's kind.
 *
 * @module utils/form
 * @example
 * \`\`\`ts
 * const post = formPayload<Post>({ title: "text" }, { title: "Hello" });
 * \`\`\`
 */
import type React from "react";

export type Fields = { [field: string]: string | boolean };
export type FieldKinds = { [field: string]: string };

const SECONDLESS_LENGTH: { [kind: string]: number } = { time: 5, datetime: 16 };

const parseJson = (value: string) => {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const listItems = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

const withZeroSeconds = (value: string, kind: string) =>
  value.length === SECONDLESS_LENGTH[kind] ? \`\${value}:00\` : value;

export const convert = (kind: string, value: string | boolean) => {
  if (typeof value === "boolean") return value;
  switch (kind) {
    case "number":
      return value === "" ? null : Number(value);
    case "time":
    case "datetime":
      return withZeroSeconds(value, kind);
    case "json":
      return parseJson(value);
    case "list":
      return listItems(value);
    case "number_list":
      return listItems(value).map(Number);
    default:
      return value;
  }
};

export const formPayload = <T,>(kinds: FieldKinds, fields: Fields) =>
  Object.fromEntries(
    Object.entries(fields).map(([field, value]) => [field, convert(kinds[field], value)]),
  ) as unknown as T;

export const fieldSetter =
  (setFields: React.Dispatch<React.SetStateAction<Fields>>) =>
  (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target,
      checked = (e.target as HTMLInputElement).checked;
    setFields((prev) => ({ ...prev, [name]: type === "checkbox" ? checked : value }));
  };
`;

const display = `/**
 * Field text for lists and views of any entity.
 *
 * @module utils/display
 * @example
 * \`\`\`ts
 * titleOf({ id: 1, title: "Hello" }); // "Hello"
 * \`\`\`
 */
type Identified = { id?: unknown };

export const display = (value: unknown) =>
  typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);

export const fieldsOf = (item: Identified) => Object.entries(item).filter(([key]) => key !== "id");

export const titleOf = (item: Identified) => display(fieldsOf(item)[0]?.[1] ?? item.id);

export const detailsOf = (item: Identified) =>
  fieldsOf(item)
    .slice(1)
    .map(([key, value]) => \`\${key} \${display(value)}\`)
    .join(" · ");
`;

const list = `/**
 * Immutable list updates by id, as a LiveView stream applies them: each batch in one pass.
 *
 * @module utils/list
 * @example
 * \`\`\`ts
 * upsertAllAt(posts, [post], 0); // replaces the post with its id, or inserts it first
 * \`\`\`
 */
type Identified = { id?: unknown };

const byId = <T extends Identified>(items: T[]) => new Map(items.map((item) => [String(item.id), item]));

const sameRecord = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const withoutIds = <T extends Identified>(list: T[], ids: unknown[]) => {
  const gone = new Set(ids.map(String));
  return list.filter(({ id }) => !gone.has(String(id)));
};

export const upsertAllAt = <T extends Identified>(list: T[], items: T[], at?: number) => {
  const incoming = byId(items),
    listed = byId(list),
    replaced = list.map((existing) => incoming.get(String(existing.id)) ?? existing),
    added = items.filter(({ id }) => !listed.has(String(id)));
  switch (true) {
    case added.length === 0:
      return replaced;
    case at === undefined || at < 0:
      return [...replaced, ...added];
    default:
      return [...replaced.slice(0, at), ...[...added].reverse(), ...replaced.slice(at)];
  }
};

export const reconcile = <T extends Identified>(list: T[], next: T[]) => {
  const previous = byId(list);
  return next.map((item) => {
    const kept = previous.get(String(item.id));
    return kept && sameRecord(kept, item) ? kept : item;
  });
};
`;

const live = `/**
 * Opens a Server-Sent Events stream and passes each message on. The HttpOnly access cookie
 * authenticates it (withCredentials), so no token is read here. A refused stream retries.
 *
 * @module utils/live
 * @example
 * \`\`\`ts
 * const connected = useLiveStream("../sse/post", onMessage);
 * \`\`\`
 */
import { useEffect, useState } from "react";
import { API_URL } from "../requests";

const RETRY_MS = 2000;

const next = (n: number) => n + 1;

export const useLiveStream = <M,>(path: string, onMessage: (message: M) => void) => {
  const [connected, setConnected] = useState(false),
    [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const source = new EventSource(new URL(path, API_URL), { withCredentials: true }),
      retries: ReturnType<typeof setTimeout>[] = [],
      retry = () => retries.push(setTimeout(setAttempt, RETRY_MS, next));

    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      if (source.readyState === EventSource.CLOSED) retry();
    };
    source.onmessage = ({ data }: MessageEvent<string>) => onMessage(JSON.parse(data));
    return () => {
      source.close();
      retries.forEach(clearTimeout);
    };
  }, [path, onMessage, attempt]);

  return connected;
};
`;

const run = `/**
 * Request error state for components: run a request, keep its last error.
 *
 * @module utils/run
 * @example
 * \`\`\`ts
 * const [error, run] = useRequestError();
 * run(createPost(post, dispatch));
 * \`\`\`
 */
import type React from "react";
import { useCallback, useState } from "react";

export const preventDefault = (e: React.FormEvent<HTMLFormElement>) => e.preventDefault();

export const useRequestError = () => {
  const [error, setError] = useState<string | null>(null),
    run = useCallback(
      (request: Promise<unknown>) =>
        request.then(() => setError(null)).catch((e: Error) => setError(e.message)),
      [],
    );
  return [error, run] as const;
};
`;

const props = `/**
 * Reusable component props for any entity: read props show one or many records, write props
 * submit or delete them.
 *
 * @module utils/props
 * @example
 * \`\`\`ts
 * type PostReadProps = EntityReadProps<Post, "post", "posts">;
 * type PostWriteProps = EntityWriteProps<Post>;
 * \`\`\`
 */
import type React from "react";
import type { Dispatch } from "redux";

export type EntityReadProps<T, One extends string, Many extends string> = { [k in One]?: T | null } & {
  [k in Many]?: T[];
} & {
  effect?: (d: Dispatch) => void;
  onSelect?: (item: T) => void;
};

export type EntityWriteProps<T> = {
  onSubmit?: (e: React.FormEvent<HTMLFormElement>, item: T | null, d: Dispatch) => void;
  submitText?: string;
  onDelete?: (item: T) => void;
};
`;

const page = `/**
 * Page checks for a paged list's page details: whether it spans pages and which way it can move.
 *
 * @module utils/page
 * @example
 * \`\`\`ts
 * hasNext({ page_number: 1, page_size: 100, total_entries: 250, total_pages: 3 }); // true
 * \`\`\`
 */
import type { PageMeta } from "../requests";

export const hasPages = (page: PageMeta | null): page is PageMeta => !!page && page.total_pages > 1;

export const hasPrev = ({ page_number }: PageMeta) => page_number > 1;

export const hasNext = ({ page_number, total_pages }: PageMeta) => page_number < total_pages;
`;

const FILES: [string, string][] = [
  ["props.ts", props],
  ["page.ts", page],
  ["form.ts", form],
  ["display.ts", display],
  ["list.ts", list],
  ["live.ts", live],
  ["run.ts", run],
];

const gen_ui_utils = async ({ LibDir }: AppData) => {
  const dir = join(LibDir, "/lib/typescript/utils/");

  return Promise.all(
    FILES.map(([filename, content]) => generateFile({ dir, filename, content }, "gen_ui_utils")),
  );
};

export { gen_ui_utils };
