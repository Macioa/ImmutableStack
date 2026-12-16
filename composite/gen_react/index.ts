/**
 * Runs the React generators selected in a genfile for one entity, writing into lib/typescript/state.
 *
 * @module composite/gen_react/index
 * @example
 * ```ts
 * import { gen_react } from "@/composite/gen_react";
 * await gen_react(generator, genTypes);
 * ```
 */
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { gen_entity_store } from "@/generators/gen_react/state";
import { addReducerToGlobal } from "@/injectors/gen_react/add_reducer_to_global";
import { gen_entity_requests } from "@/generators/gen_react/gen_entitiy_requests";
import { gen_entity_api_response } from "@/generators/gen_react/gen_entity_api_response";
import { gen_demo_components } from "@/generators/gen_react/demo_components";
import { gen_entity_live_requests } from "@/generators/gen_react/gen_entity_live_requests";
import { join } from "@/utils/path";
import { execute as exec } from "@/runners";

const gen_react = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const _stateDir = join(generator.AppData.LibDir, "lib/typescript/state"),
    _stateDirMadeBeforeGenerators = await exec(
      { dir: generator.AppData.LibDir, command: `mkdir -p lib/typescript/state` },
      "gen_react",
    ),
    { stateSlice, requests, liveRequests, demoComponents } = generator.generate;

  return Promise.all([
    stateSlice && addReducerToGlobal(generator),
    demoComponents &&
      stateSlice &&
      (requests || liveRequests) &&
      gen_demo_components(generator, genTypes),
    stateSlice && gen_entity_store(generator, genTypes),
    requests && gen_entity_requests(generator, genTypes),
    requests && gen_entity_api_response(generator, genTypes),
    liveRequests && stateSlice && gen_entity_live_requests(generator),
  ]);
};

export { gen_react };
