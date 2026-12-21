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
import { gen_tenant_runtime } from "@/generators/gen_phoenix/gen_tenant_runtime";
import { gen_access_tags_migration } from "@/generators/gen_phoenix/gen_access_tags_migration";
import { inject_tenant } from "@/injectors/gen_phoenix/inject_tenant";
import { gen_phx_live } from "@/generators/gen_phoenix/gen_phx_live";
import { gen_phx_live_access_tests } from "@/generators/gen_phoenix/gen_phx_live/access_tests";
import { inject_live_router } from "@/injectors/gen_phoenix/inject_live_router";
import { inject_embedded } from "@/injectors/gen_phoenix/inject_embedded";
import { sync_graphql_entity } from "@/injectors/add_graphql";
import { gen_embedded_setup } from "@/generators/gen_phoenix/gen_embedded_setup";

const has_embedded = ({ Schema, ImmutableGlobal }: GenTypes) =>
  Object.values((Schema || ImmutableGlobal)?.ex || {}).includes("embedded");

const gen_embedded = (generator: ImmutableGenerator) =>
  Promise.all([gen_embedded_setup(generator), inject_embedded(generator)]);

/**
 * The LiveView stream, run after inject_router since both edit the router.
 * The stream sends the API's JSON, so it writes the JSON handler when no controller did.
 */
const gen_live_after_router = (generator: ImmutableGenerator, genTypes: GenTypes) =>
  Promise.all([
    gen_phx_live(generator),
    gen_phx_live_access_tests(generator),
    generator.generate.http_controller ? null : gen_json_handler(generator, genTypes),
    inject_live_router(generator),
  ]);

/** Run last: it reads the rule in the controller and the repo in the context */
const sync_graphql = ({ AppData, target, name }: ImmutableGenerator) =>
  sync_graphql_entity(AppData, target.Api, `${AppData.AppNameCamel}.${name.singleUpperCamel}`);

const gen_phx = async (generator: ImmutableGenerator, genTypes: GenTypes) => {
  const gen = generator.generate;
  let res: any = [await inject_gen_db(generator)];

  if (generator.tenant)
    res.push(await gen_tenant_runtime(generator), await inject_tenant(generator));

  if (gen.schema && has_embedded(genTypes)) res.push(await gen_embedded(generator));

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
  if (gen.http_controller || gen.live) res.push(await gen_access_tags_migration(generator));
  if (gen.live) res.push(await gen_live_after_router(generator, genTypes));
  if (gen.http_controller) res.push(await sync_graphql(generator));

  return res;
};

export { gen_phx };
