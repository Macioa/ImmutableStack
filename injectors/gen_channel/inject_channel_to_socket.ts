/**
 * Adds a channel route for a generated channel to the user socket.
 *
 * @module injectors/gen_channel/inject_channel_to_socket
 * @example
 * ```ts
 * import { inject_channel_to_socket } from "@/injectors/gen_channel/inject_channel_to_socket";
 * inject_channel_to_socket(names, appData);
 * ```
 */
import { join } from "@/utils/path";
import { Injection, InjectType, inject_file } from "..";
import { Names } from "@/commands/immutable_gen";
import { AppData } from "@/readers/get_app_data";

const inject_channel_to_socket = async (
  { singleUpperCamel, singleSnake }: Names,
  { WebDir, AppNameCamel }: AppData,
) => {
  const file = join(WebDir || "", "lib/channels/user_socket.ex"),
    content = `\nchannel "${singleSnake}:*", ${AppNameCamel}Web.${singleUpperCamel}Channel\n`,
    injections: Injection[] = [[InjectType.AFTER, /use\sPhoenix.Socket/gm, content]];
  return inject_file(
    {
      file,
      injections,
    },
    "inject_channel_to_socket",
  );
};
export { inject_channel_to_socket };
