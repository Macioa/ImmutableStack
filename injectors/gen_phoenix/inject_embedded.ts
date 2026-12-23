/**
 * Wires imm_embed into a genfile's database the first time an entity has an `embedded` field: the
 * imm_embed dep in the database app, its repo's Postgrex types, the Hugging Face key in every env's
 * external_service_keys/embedding.exs and the Torus token (HUGGINGFACE_API_KEY) set in runtime.exs.
 *
 * @module injectors/gen_phoenix/inject_embedded
 * @example
 * ```ts
 * import { inject_embedded } from "@/injectors/gen_phoenix/inject_embedded";
 * await inject_embedded(generator);
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { append_once } from "@/injectors/index";
import { rewrite_if_exists } from "@/injectors/shared/whole_file";
import { with_mix_dep } from "@/injectors/shared/mix_deps";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { gen_category_keys, KeyCategory } from "@/generators/init_configs/gen_keys";
import { postgrexTypesModule } from "@/generators/gen_phoenix/gen_embedded_setup";
import { immLibDep } from "@/utils/imm_libs";

const IMM_EMBED_DEP = immLibDep("imm_embed");

const embeddingKeys: KeyCategory = {
  category: "embedding",
  title: "Embedding",
  groups: () => [
    {
      group: "huggingface",
      comment: ["Hugging Face token for imm_embed's default embedder (embedded fields)."],
      keys: [["api_key", ""]],
    },
  ],
};

const ENV_CONFIG_IMPORT = /\n((?:#[^\n]*\n)*import_config "#\{config_env\(\)\}\/config\.exs")/;

const withRepoTypes =
  ({ OtpApp, Repo }: ImmutableGenerator["target"]["Db"]) =>
  (content: string) => {
    const line = `config :${OtpApp}, ${Repo}, types: ${postgrexTypesModule(Repo)}`;
    return content.includes(line) ? content : content.replace(ENV_CONFIG_IMPORT, `\n${line}\n\n$1`);
  };

const RUNTIME_MARKER = "# ** EMBEDDED **";

const runtimeToken = (camel: string) => `
${RUNTIME_MARKER}
if token = ${camel}.Settings.get("HUGGINGFACE_API_KEY"),
  do: config(:torus, Torus.Embeddings.HuggingFace, token: token)
`;

const appendIfExists = (file: string, marker: string, text: string) =>
  existsSync(file) ? append_once(file, marker, text, "inject_embedded") : [];

const inject_embedded = ({ AppData, target }: ImmutableGenerator) => {
  const { Db } = target,
    { UmbrellaDir, AppNameCamel } = AppData,
    config = join(UmbrellaDir, "config");
  return Promise.all([
    rewrite_if_exists(join(Db.DbDir, "mix.exs"), with_mix_dep(IMM_EMBED_DEP), "inject_embedded"),
    rewrite_if_exists(join(config, "config.exs"), withRepoTypes(Db), "inject_embedded"),
    appendIfExists(join(config, "runtime.exs"), RUNTIME_MARKER, runtimeToken(AppNameCamel)),
    gen_category_keys(AppData, embeddingKeys),
  ]);
};

export { inject_embedded };
