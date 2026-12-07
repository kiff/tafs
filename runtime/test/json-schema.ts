/**
 * The part of JSON Schema (draft 2020-12) the contracts use, checked without a dependency: type, const, enum, not,
 * oneOf, anyOf, $ref to the root's $defs, properties, required, additionalProperties: false, items, minItems, maxItems,
 * minLength and maxLength (in characters), pattern, minimum and maximum. `format` is a note for readers, not checked.
 * Returns each problem as "path: what".
 */
type Schema = Record<string, unknown>;

export function schemaErrors(value: unknown, schema: Schema, root: Schema = schema, path = ""): string[] {
  const errs: string[] = [];
  const at = path || "(root)";
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.replace(/^#\/\$defs\//, "");
    const def = (root.$defs as Record<string, Schema> | undefined)?.[name];
    if (!def) return [`${at}: no $defs ${name}`];
    return schemaErrors(value, def, root, path);
  }
  if ("const" in schema && JSON.stringify(value) !== JSON.stringify(schema.const)) errs.push(`${at}: not ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) errs.push(`${at}: not one of the enum`);
  if (schema.not && !schemaErrors(value, schema.not as Schema, root, path).length) errs.push(`${at}: matches "not"`);
  if (Array.isArray(schema.oneOf)) {
    const n = (schema.oneOf as Schema[]).filter((s) => !schemaErrors(value, s, root, path).length).length;
    if (n !== 1) errs.push(`${at}: matches ${n} of oneOf`);
  }
  if (Array.isArray(schema.anyOf) && !(schema.anyOf as Schema[]).some((s) => !schemaErrors(value, s, root, path).length)) errs.push(`${at}: matches none of anyOf`);
  const type = schema.type as string | undefined;
  const is = {
    object: typeof value === "object" && value !== null && !Array.isArray(value),
    array: Array.isArray(value),
    string: typeof value === "string",
    integer: Number.isInteger(value),
    number: typeof value === "number" && Number.isFinite(value),
    boolean: typeof value === "boolean",
    null: value === null,
  } as Record<string, boolean>;
  if (type && !is[type]) return [...errs, `${at}: not ${type}`];
  if (is.object && (schema.properties || schema.required || schema.additionalProperties === false)) {
    const o = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const r of (schema.required ?? []) as string[]) if (!(r in o)) errs.push(`${path ? `${path}.` : ""}${r}: missing`);
    for (const [k, v] of Object.entries(o)) {
      const p = `${path ? `${path}.` : ""}${k}`;
      if (props[k]) errs.push(...schemaErrors(v, props[k], root, p));
      else if (schema.additionalProperties === false) errs.push(`${p}: not allowed`);
    }
  }
  if (is.array) {
    const a = value as unknown[];
    if (typeof schema.minItems === "number" && a.length < schema.minItems) errs.push(`${at}: fewer than ${schema.minItems}`);
    if (typeof schema.maxItems === "number" && a.length > schema.maxItems) errs.push(`${at}: more than ${schema.maxItems}`);
    if (schema.items) a.forEach((x, i) => errs.push(...schemaErrors(x, schema.items as Schema, root, `${path}[${i}]`)));
  }
  if (is.string) {
    const s = value as string, n = [...s].length;
    if (typeof schema.minLength === "number" && n < schema.minLength) errs.push(`${at}: shorter than ${schema.minLength}`);
    if (typeof schema.maxLength === "number" && n > schema.maxLength) errs.push(`${at}: longer than ${schema.maxLength}`);
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(s)) errs.push(`${at}: doesn't match ${schema.pattern}`);
  }
  if (is.number) {
    const x = value as number;
    if (typeof schema.minimum === "number" && x < schema.minimum) errs.push(`${at}: under ${schema.minimum}`);
    if (typeof schema.maximum === "number" && x > schema.maximum) errs.push(`${at}: over ${schema.maximum}`);
  }
  return errs;
}
