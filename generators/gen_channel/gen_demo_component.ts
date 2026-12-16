/**
 * Writes a React demo component that joins a Phoenix channel and shows its messages.
 *
 * @module generators/gen_channel/gen_demo_component
 * @example
 * ```ts
 * import { gen_channel_demo_component } from "@/generators/gen_channel/gen_demo_component";
 * gen_channel_demo_component(names, appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { generateFile } from "@/generators/index";
import { Names } from "@/commands/immutable_gen";

const gen_channel_demo_component = (
  { singleUpperCamel, singleSnake }: Names,
  { LibDir }: AppData,
) => {
  const filename = `${singleUpperCamel}Channel.tsx`,
    dir = join(LibDir, "lib/typescript/components"),
    content = `/**
 * Demo panel for the ${singleSnake} channel: joins a room, shows its status and sends messages.
 *
 * @module components/${singleUpperCamel}Channel
 * @example
 * \`\`\`tsx
 * import ${singleUpperCamel}ChannelComponent from "./components/${singleUpperCamel}Channel";
 * <${singleUpperCamel}ChannelComponent />;
 * \`\`\`
 */
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import use${singleUpperCamel}Channel from "../requests/${singleUpperCamel}Channel";
import "./styles.css";

type Message = { id: number; body: string };

const statusOf = (joined: boolean, error: string | null) => {
  switch (true) {
    case !!error:
      return "error";
    case joined:
      return "connected";
    default:
      return "joining";
  }
};

const statusText = {
  error: "Channel error",
  connected: "${singleUpperCamel} channel joined",
  joining: "Joining channel…",
};

/** Keeps the last 20 broadcasts */
const keepLast = (body: string) => (prev: Message[]) => [
  ...prev.slice(-19),
  { id: performance.now(), body },
];

export default function ${singleUpperCamel}ChannelComponent() {
  const { channel, joined, error, push, on, off } =
      use${singleUpperCamel}Channel("${singleSnake}:lobby"),
    [messages, setMessages] = useState<Message[]>([]),
    [draft, setDraft] = useState(""),
    send = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!draft.trim()) return;
      push("message", { body: draft.trim() });
      setDraft("");
    },
    status = statusOf(joined, error);

  useEffect(() => {
    if (!joined || !channel) return;
    on("message", ({ body }) => setMessages(keepLast(body)));
    return () => off("message");
  }, [joined, channel]);

  return (
    <div className="channel-panel">
      <div className={\`status-pill status-\${status}\`} role="status">
        <span className="status-dot" />
        {statusText[status]}
        {error && <span className="muted"> - {error}</span>}
      </div>
      <ul className="message-log" aria-live="polite">
        {messages.length ? (
          messages.map(({ id, body }) => <li key={id}>{body}</li>)
        ) : (
          <li className="muted">Broadcasts on ${singleSnake}:lobby show up here</li>
        )}
      </ul>
      <form className="inline-form" onSubmit={send}>
        <label htmlFor="${singleSnake}-message" className="visually-hidden">
          Message
        </label>
        <input
          id="${singleSnake}-message"
          value={draft}
          placeholder="Say something to the ${singleSnake}"
          disabled={!joined}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="form-submit-btn" disabled={!joined}>
          Send
        </button>
      </form>
    </div>
  );
}
`;
  return generateFile({ filename, dir, content }, "gen_channel_demo_component");
};

export { gen_channel_demo_component };
