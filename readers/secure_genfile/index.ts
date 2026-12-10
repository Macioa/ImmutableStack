/**
 * Reads a secure genfile: its generator config and its secret field names, plus the app data and
 * where the code goes. Refuses a genfile without auth_tags or without fields. Every ImmutableGlobal
 * field is secret; field names become Elixir atoms and DB columns, so they must match FIELD_NAME.
 *
 * @module readers/secure_genfile/index
 * @example
 * ```ts
 * import { readSecureGenFile } from "@/readers/secure_genfile";
 * const secure = await readSecureGenFile(".secure_genfile_api_key.ts");
 * ```
 */
import * as fs from "fs";
import { getAppData, AppData } from "@/readers/get_app_data";
import { getGenerator } from "@/readers/genfile/generator";
import { getGenTypes, getTypeEquivalents } from "@/readers/genfile/typedict";
import { genTarget, GenTarget } from "@/readers/genfile/gen_target";
import { getNamesFromSingularSnakeCase as getNames, Names } from "@/utils/string";
import { log } from "@/utils/logger";

type SecureValidation = {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternFlags?: string;
  errorMessage?: string;
};

type SecureGenerate = {
  schema: string;
  databaseTable: string;
  context: string;
  http_controller: string;
  component?: string;
  test?: boolean;
};

type SecureGenerator = {
  name: Names;
  AppData: AppData;
  target: GenTarget;
  auth_tags: string[];
  fields: string[];
  validation: { [field: string]: SecureValidation };
  generate: SecureGenerate;
};

type ParsedSecureGenfile = {
  name: string;
  api?: string;
  db?: string;
  ui?: string[];
  auth_tags?: string[];
  validation?: { [field: string]: SecureValidation };
  generate: SecureGenerate;
};

const FIELD_NAME = /^[a-z][a-z0-9_]*$/;

const secretFields = (fileContent: string) => {
  const types = getGenTypes(fileContent, getTypeEquivalents(fileContent)),
    { ImmutableGlobal } = types,
    fields = Object.keys(ImmutableGlobal?.ex || {}),
    bad = fields.filter((field) => !FIELD_NAME.test(field));
  if (!fields.length)
    throw new Error("secure genfile: declare at least one field in ImmutableGlobal");
  if (bad.length)
    throw new Error(`secure genfile: field names must be snake_case: ${bad.join(", ")}`);
  return fields;
};

const requireAuthTags = (tags: unknown): string[] => {
  const list = Array.isArray(tags)
    ? tags.filter((tag) => typeof tag === "string" && tag.trim())
    : [];
  if (!list.length)
    throw new Error("secure genfile: auth_tags is required (at least one tag or group)");
  return list;
};

const requireGenerate = (generate: SecureGenerate | undefined) => {
  const keys = ["schema", "databaseTable", "context", "http_controller"] as const,
    missing = keys.filter((key) => !generate?.[key]);
  if (missing.length) throw new Error(`secure genfile: generate needs ${missing.join(", ")}`);
  return generate as SecureGenerate;
};

const readSecureGenFile = async (filePath: string): Promise<SecureGenerator> => {
  const fileContent = fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n"),
    _reading = log({ level: 3, color: "BLUE" }, `\nReading secure genfile: ${filePath}`),
    parsed = getGenerator(fileContent) as ParsedSecureGenfile,
    AppData = await getAppData(),
    names = getNames(parsed?.name),
    fields = secretFields(fileContent);
  if (!AppData) throw new Error("AppData not found");
  if (!names) throw new Error(`secure genfile: invalid name ${parsed?.name}`);

  return {
    name: names,
    AppData,
    target: genTarget(AppData, { api: parsed.api, db: parsed.db, ui: parsed.ui }),
    auth_tags: requireAuthTags(parsed.auth_tags),
    fields,
    validation: parsed.validation || {},
    generate: requireGenerate(parsed.generate),
  };
};

export { readSecureGenFile, requireAuthTags };
export type { SecureGenerator, SecureValidation, SecureGenerate };
