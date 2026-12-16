/**
 * The gen_channel command's operations: checks, quick mode, the channel generators and its log.
 *
 * @module composite/gen_channel/command
 * @example
 * ```ts
 * import { run_gen_channel } from "@/composite/gen_channel/command";
 * await run_gen_channel(names, appData, { quick: true });
 * ```
 */
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { gen_channel_demo_component } from "@/generators/gen_channel/gen_demo_component";
import { gen_phx_channel } from "@/generators/gen_channel/gen_phx_channel";
import { gen_phx_channel_case } from "@/generators/gen_channel/gen_phx_channel_case";
import { gen_phx_channel_test } from "@/generators/gen_channel/gen_phx_channel_test";
import { gen_phx_channel_cluster_test } from "@/generators/gen_channel/gen_phx_channel_cluster_test";
import { gen_react_channel } from "@/generators/gen_channel/gen_react_channel";
import { inject_channel_to_socket } from "@/injectors/gen_channel/inject_channel_to_socket";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { timed } from "@/utils/profile";
import { Names } from "@/utils/string";

/** Runs every channel generator and injector together */
const generate_channel = (name: Names, appdata: AppData) =>
  run_command(() =>
    timed("channel generators", () =>
      Promise.all([
        gen_phx_channel(name, appdata),
        gen_react_channel(name, appdata),
        inject_channel_to_socket(name, appdata),
        gen_channel_demo_component(name, appdata),
        gen_phx_channel_case(appdata),
        gen_phx_channel_test(name, appdata),
        gen_phx_channel_cluster_test(name, appdata),
      ]),
    ),
  );

/** Generates channel <name> and logs it */
const run_gen_channel = async (
  name: Names,
  appdata: AppData,
  { quick }: { quick?: boolean } = {},
) => {
  const _inUse = exit_if_name_in_use(
      [join(appdata.WebDir, "lib/channels", `${name.singleSnake}_channel.ex`)],
      { label: "Channel", name: name.singleSnake },
    ),
    _cache = setUmbrellaDirCache(appdata.UmbrellaDir),
    _quick = start_quick_mode(appdata.AppNameSnake, "gen_channel", { quick }),
    _logged = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating ${name.singleSnake} Channel...\n\n`,
    ),
    _operations = await generate_channel(name, appdata);

  writeLog(appdata.UmbrellaDir, `generate_${name.singleSnake}_channel`);
  log({ level: 1, color: "GREEN" }, `\n\n ${name.singleUpperCamel} Channel Complete\n\n`);
};

export { run_gen_channel };
