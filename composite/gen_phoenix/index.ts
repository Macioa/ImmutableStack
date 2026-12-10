/**
 * Runs the Phoenix generators selected in a genfile for one entity.
 *
 * @module composite/gen_phoenix/index
 * @example
 * ```ts
 * import { gen_phx } from "@/composite/gen_phoenix";
 * await gen_phx(generator, genTypes);
 * ```
 */
import { gen_phx_context } from "@/generators/gen_phoenix/gen_phx_context";
import { gen_phx_context_test } from "@/generators/gen_phoenix/gen_phx_context/test";
import { gen_json_handler, gen_phx_controller } from "@/generators/gen_phoenix/gen_phx_controller";
import { gen_schema, schema_exists } from "@/generators/gen_phoenix/phx_gen_schema";
import { GenTypes, ImmutableGenerator } from "@/commands/immutable_gen";
import { inject_router } from "@/injectors/gen_phoenix/inject_router";
import { mark_schema } from "@/injectors/gen_phoenix/mark_schema";
import { inject_gen_db } from "@/injectors/gen_phoenix/inject_gen_db";
import { gen_phx_live } from "@/generators/gen_phoenix/gen_phx_live";
import { gen_phx_live_access_tests } from "@/generators/gen_phoenix/gen_phx_live/access_tests";
import { inject_live_router } from "@/injectors/gen_phoenix/inject_live_router";

const gen_phx = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const gen = generator.generate;
  let res: any = [await inject_gen_db(generator)];

  if (gen.schema) {
    const keptSchemaMarkedWhenFirstGenerated = schema_exists(generator),
      schema = await gen_schema(generator, genTypes);
    if (!keptSchemaMarkedWhenFirstGenerated) await mark_schema(generator);
    res.push(schema);
  }

  if (gen.context) {
    res.push(await gen_phx_context(generator, genTypes));
    if (gen.test) res.push(await gen_phx_context_test(generator, genTypes));
  }
  if (gen.http_controller)
    res.push(
      await Promise.all([
        gen_phx_controller(generator, genTypes),
        gen_json_handler(generator, genTypes),
        inject_router(generator),
      ]),
    );
  // After inject_router: both edit the router. The stream sends the API's JSON, so live writes it too.
  if (gen.live)
    res.push(
      await Promise.all([
        gen_phx_live(generator),
        gen_phx_live_access_tests(generator),
        gen.http_controller ? null : gen_json_handler(generator, genTypes),
        inject_live_router(generator),
      ]),
    );

  return res;
};

export { gen_phx };
