/**
 * Writes the hero animation component and styles once, to lib/typescript/components/evolution, for every UI;
 * assets/ writes its evolution.riv.br there.
 *
 * @module composite/init_react/init_evolution
 * @example
 * ```ts
 * import { init_evolution } from "@/composite/init_react/init_evolution";
 * await init_evolution(appData, "ui");
 * ```
 */
import { gen_evolution_tsx } from "../../generators/init_react/evolution/gen_evolution_tsx";
import { gen_evolution_css } from "../../generators/init_react/evolution/gen_evolution_css";
import { gen_evolution_player } from "../../generators/init_react/evolution/gen_evolution_player";
import { gen_evolution_reactions } from "../../generators/init_react/evolution/gen_evolution_reactions";
import { gen_evolution_brotli_types } from "../../generators/init_react/evolution/gen_evolution_brotli_types";
import { gen_evolution_timeline } from "../../generators/init_react/evolution/gen_evolution_timeline";
import { gen_vite_brotli } from "../../generators/init_react/evolution/gen_vite_brotli";
import { inject_evolution_vite } from "../../injectors/init_react/inject_evolution_vite";
import { AppData } from "../../readers/get_app_data";

/** The hero animation; assets/ writes its evolution.riv.br */
const init_evolution = async (appdata: AppData, uiName: string = "ui") =>
  Promise.all([
    gen_evolution_tsx(appdata, uiName),
    gen_evolution_css(appdata, uiName),
    gen_evolution_player(appdata, uiName),
    gen_evolution_reactions(appdata, uiName),
    gen_evolution_brotli_types(appdata, uiName),
    gen_evolution_timeline(appdata, uiName),
    gen_vite_brotli(appdata, uiName),
    inject_evolution_vite(appdata, uiName),
  ]);

export { init_evolution };
