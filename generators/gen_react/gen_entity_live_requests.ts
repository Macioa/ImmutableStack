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
    { singleUpperCamel, singleSnake, pluralSnake, pluralUpperCamel, singleLowerCamel } = name,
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
import { useEffect, useState } from "react";
import type { Dispatch } from "redux";
import type { ${singleUpperCamel} } from "../state/${singleUpperCamel}";
import { insert${singleUpperCamel}, remove${singleUpperCamel}, set${pluralUpperCamel} } from "../state/${singleUpperCamel}";
import { API_URL, readToken } from ".";

// The ops ${singleUpperCamel}Live.Stream gives a LiveView: stream/3, stream_insert/4, stream_delete/3
type ${singleUpperCamel}Message =
  | { op: "mount"; ${pluralSnake}: ${singleUpperCamel}[] }
  | { op: "insert"; ${singleSnake}: ${singleUpperCamel}; at: number | null }
  | { op: "delete"; ${singleSnake}: ${singleUpperCamel} };

const RETRY_MS = 2000;

// EventSource cannot send headers: the token goes in the query
const streamUrl = () => {
  const url = new URL("../sse/${singleSnake}", API_URL),
    token = readToken();
  if (token) url.searchParams.set("token", token);
  return url;
};

// handle_info/2
export const handleInfo = (message: ${singleUpperCamel}Message, dispatch: Dispatch) => {
  switch (message.op) {
    case "mount":
      return dispatch(set${pluralUpperCamel}(message.${pluralSnake}));
    case "insert":
      return dispatch(insert${singleUpperCamel}({ ${singleLowerCamel}: message.${singleSnake}, at: message.at ?? undefined }));
    case "delete":
      return dispatch(remove${singleUpperCamel}(message.${singleSnake}));
  }
};

// mount/3: the server sends the list, then every change. A refused stream (signed out) retries,
// with the token read again, so it connects once the user signs in.
export const ${hook} = (dispatch: Dispatch) => {
  const [connected, setConnected] = useState(false),
    [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const source = new EventSource(streamUrl()),
      retry = () => setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);

    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      if (source.readyState === EventSource.CLOSED) retry();
    };
    source.onmessage = ({ data }: MessageEvent<string>) => handleInfo(JSON.parse(data), dispatch);
    return () => source.close();
  }, [dispatch, attempt]);

  return connected;
};
`;

  return generateFile(
    { dir: filedir, filename: `${singleUpperCamel}Live.tsx`, content },
    "gen_entity_live_requests",
  );
};

export { gen_entity_live_requests };
