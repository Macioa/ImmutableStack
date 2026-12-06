/**
 * Writes a React hook that joins a Phoenix channel topic.
 *
 * @module generators/gen_channel/gen_react_channel
 * @example
 * ```ts
 * import { gen_react_channel } from "@/generators/gen_channel/gen_react_channel";
 * gen_react_channel(names, appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { generateFile } from "@/generators/index";
import { Names } from "@/commands/immutable_gen";

const gen_react_channel = ({ singleUpperCamel }: Names, { LibDir }: AppData) => {
  const filename = `${singleUpperCamel}Channel.ts`,
    dir = join(LibDir, "lib/typescript/requests"),
    content = `/**
 * React hook for the ${singleUpperCamel} Phoenix channel: joins a topic and tracks its state and messages.
 *
 * @module requests/${singleUpperCamel}Channel
 * @example
 * \`\`\`tsx
 * import use${singleUpperCamel}Channel from "../requests/${singleUpperCamel}Channel";
 * const channel = use${singleUpperCamel}Channel(topic);
 * \`\`\`
 */
import { useEffect, useRef, useState } from "react";
import { Channel } from "phoenix";
import { usePhoenixSocket } from "../utils/PhoenixSocketContext";

export default function use${singleUpperCamel}Channel(topic: string, params = {}) {
  const { socket, connected } = usePhoenixSocket(),
    [channel, setChannel] = useState<Channel | null>(null),
    [joined, setJoined] = useState(false),
    [error, setError] = useState<string | null>(null),
    channelRef = useRef<Channel | null>(null);

  useEffect(() => {
    if (!socket || !connected) return;

    const chan = socket.channel(topic, params);
    channelRef.current = chan;
    setChannel(chan);

    chan
      .join()
      .receive("ok", () => {
        console.log(\`[Phoenix] Channel joined: \${topic}\`);
        setJoined(true);
        setError(null);
      })
      .receive("error", (e) => {
        console.log(\`[Phoenix] Channel join error: \${topic}\`, e);
        setJoined(false);
        setError(e?.reason || "join error");
      });

    return () => {
      chan.leave();
    };
  }, [socket, connected, topic]);

  return {
    channel,
    joined,
    error,
    push: (event: string, payload: any) => channel?.push(event, payload),
    on: (event: string, callback: (payload: any) => void) =>
      channel?.on(event, callback),
    off: (event: string) => channel?.off(event),
  };
};`;

  return generateFile({ filename, dir, content }, "gen_react_channel");
};

export { gen_react_channel };
