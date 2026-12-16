/**
 * Writes an entity's live request, requests/<Entity>Live.tsx: a hook that opens its
 * /sse/<entity> stream and applies each stream op to the entity's slice, mirroring the
 * mount and handle_info of `<Entity>Live.Stream`.
 *
 * @module generators/gen_react/gen_entity_live_requests
 * @example
 * ```ts
 * import { gen_entity_live_requests } from "@/generators/gen_react/gen_entity_live_requests";
 * await gen_entity_live_requests(generator);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, ImmutableLiveRequests } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/gen_react";

const gen_entity_live_requests = async (generator: ImmutableGenerator) => {
  const { name, AppData, generate } = generator,
    { singleUpperCamel, singleSnake, pluralUpperCamel, pluralLowerCamel } = name,
    { name: hook } = generate.liveRequests as ImmutableLiveRequests,
    filedir = join(AppData.LibDir || "", "lib/typescript/requests/"),
    content = `/**
 * The live request for ${singleUpperCamel}: opens /sse/${singleSnake} and applies the stream ops
 * ${singleUpperCamel}Live.Stream gives a LiveView, into the same slice the REST requests fill.
 *
 * @module requests/${singleUpperCamel}Live
 * @example
 * \`\`\`tsx
 * const connected = ${hook}(dispatch);
 * \`\`\`
 */
import { useCallback } from "react";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} } from "../state/${singleUpperCamel}";
import { insert${pluralUpperCamel}, mount${pluralUpperCamel}, remove${pluralUpperCamel} } from "../state/${singleUpperCamel}";
import { useLiveStream } from "../utils/live";

type ${singleUpperCamel}StreamOp =
  | { op: "mount"; items: ${singleUpperCamel}[] }
  | { op: "insert"; items: ${singleUpperCamel}[]; at: number | null }
  | { op: "delete"; ids: string[] };

export const handleInfo = (message: ${singleUpperCamel}StreamOp, dispatch: Dispatch) => {
  switch (message.op) {
    case "mount":
      return dispatch(mount${pluralUpperCamel}(message.items));
    case "insert":
      return dispatch(insert${pluralUpperCamel}({ ${pluralLowerCamel}: message.items, at: message.at ?? undefined }));
    case "delete":
      return dispatch(remove${pluralUpperCamel}(message.ids));
  }
};

export const ${hook} = (dispatch: Dispatch) => {
  const onMessage = useCallback((message: ${singleUpperCamel}StreamOp) => handleInfo(message, dispatch), [dispatch]);
  return useLiveStream("../sse/${singleSnake}", onMessage);
};
`;

  return generateFile(
    { dir: filedir, filename: `${singleUpperCamel}Live.tsx`, content },
    "gen_entity_live_requests",
  );
};

export { gen_entity_live_requests };
