/**
 * Builds the generated context test's module attributes (valid, update and invalid attrs) and field assertions from the entity's own fields, matching the schema phx.gen.json writes.
 *
 * @module generators/gen_phoenix/gen_phx_context/test/attrs
 * @example
 * ```ts
 * import { module_attrs } from "@/generators/gen_phoenix/gen_phx_context/test/attrs";
 * const attrs = module_attrs({ name: "string", age: "integer" });
 * ```
 */
import { invalid_when_missing } from "@/generators/gen_phoenix/phx_gen_schema";
import { arrayInner } from "@/readers/genfile/typedict";

type FieldMap = { [field: string]: string };

const UUIDS = [`"6f1d1b8e-2c1a-4b6e-9a3f-1d2c3b4a5e01"`, `"6f1d1b8e-2c1a-4b6e-9a3f-1d2c3b4a5e02"`];

/** A list of the inner type's literals: array<integer> -> [1], [2] */
const listLiterals = (inner: string): [string, string] => {
  const [valid, update] = literals(inner);
  return [`[${valid}]`, `[${update}]`];
};

/** Elixir literals for a field type: [valid, update] */
const literals = (type: string): [string, string] => {
  const inner = arrayInner(type);
  if (inner) return listLiterals(inner);
  switch (type) {
    case "integer":
    case "id":
      return ["1", "2"];
    case "float":
      return ["1.0", "2.0"];
    case "decimal":
      return [`Decimal.new("1.5")`, `Decimal.new("2.5")`];
    case "boolean":
      return ["true", "false"];
    case "date":
      return ["~D[2024-01-01]", "~D[2024-01-02]"];
    case "time":
      return ["~T[10:00:00]", "~T[11:00:00]"];
    case "naive_datetime":
      return ["~N[2024-01-01 10:00:00]", "~N[2024-01-02 10:00:00]"];
    case "utc_datetime":
      return ["~U[2024-01-01 10:00:00Z]", "~U[2024-01-02 10:00:00Z]"];
    case "map":
    case "json":
      return [`%{"key" => "1"}`, `%{"key" => "2"}`];
    case "uuid":
    case "binary_id":
      return [UUIDS[0], UUIDS[1]];
    default:
      return [`"1"`, `"2"`];
  }
};

/** Types the dynamic query can filter on from a string param */
const FILTERABLE: { [type: string]: (literal: string) => string } = {
  integer: (l) => l,
  string: (l) => l.replace(/"/g, ""),
};

const attrs_map = (fields: FieldMap, index: 0 | 1) =>
  `%{${Object.entries(fields)
    .map(([k, t]) => `${k}: ${literals(t)[index]}`)
    .join(", ")}}`;

/** The attrs without the last field a row needs, or "" when every row is valid without any field */
const invalid_attrs = (fields: FieldMap) => {
  const dropped = Object.keys(fields)
      .filter((name) => invalid_when_missing(fields[name]))
      .pop(),
    kept = Object.entries(fields).filter(([name]) => name !== dropped);
  return dropped ? attrs_map(Object.fromEntries(kept), 0) : "";
};

const filter_field = (fields: FieldMap) => {
  const [field, type] = Object.entries(fields).find(([, t]) => FILTERABLE[t]) || [];
  return field && type ? { field, value: FILTERABLE[type](literals(type)[0]) } : null;
};

/** One assertion per field; decimals compare by value, not representation */
const update_assertions = (fields: FieldMap, entity: string) =>
  Object.entries(fields)
    .map(([k, t]) =>
      t === "decimal"
        ? `    assert Decimal.equal?(${entity}.${k}, @update_attrs.${k})`
        : `    assert ${entity}.${k} == @update_attrs.${k}`,
    )
    .join("\n");

const module_attrs = (fields: FieldMap) => {
  const invalid = invalid_attrs(fields);
  return `
  @valid_attrs ${attrs_map(fields, 0)}
  @update_attrs ${attrs_map(fields, 1)}${invalid && `\n  @invalid_attrs ${invalid}`}`;
};

export type { FieldMap };
export { module_attrs, invalid_attrs, filter_field, update_assertions };
