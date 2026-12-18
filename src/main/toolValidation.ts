export interface ToolValidationResult {
  ok: boolean;
  errors: string[];
}

type JsonSchema = Record<string, unknown>;

function valueType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function schemaTypes(schema: JsonSchema): string[] {
  const raw = schema.type;
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw))
    return raw.filter((item): item is string => typeof item === "string");
  return [];
}

function matchesType(value: unknown, expected: string): boolean {
  if (expected === "null") return value === null;
  if (expected === "array") return Array.isArray(value);
  if (expected === "object")
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  if (expected === "integer")
    return typeof value === "number" && Number.isInteger(value);
  if (expected === "number")
    return typeof value === "number" && Number.isFinite(value);
  return typeof value === expected;
}

function validateNode(
  schema: JsonSchema,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (
    Array.isArray(schema.enum) &&
    !schema.enum.some((item) => Object.is(item, value))
  ) {
    errors.push(
      `${path} must be one of: ${schema.enum.map(String).join(", ")}`,
    );
    return;
  }

  const types = schemaTypes(schema);
  if (
    types.length > 0 &&
    !types.some((expected) => matchesType(value, expected))
  ) {
    errors.push(
      `${path} must be ${types.join(" or ")}, received ${valueType(value)}`,
    );
    return;
  }

  if (typeof value === "string") {
    const minLength = Number(schema.minLength);
    const maxLength = Number(schema.maxLength);
    if (Number.isFinite(minLength) && value.length < minLength)
      errors.push(`${path} must contain at least ${minLength} characters`);
    if (Number.isFinite(maxLength) && value.length > maxLength)
      errors.push(`${path} must contain at most ${maxLength} characters`);
    if (typeof schema.pattern === "string") {
      try {
        if (!new RegExp(schema.pattern).test(value))
          errors.push(`${path} has an invalid format`);
      } catch {
        
      }
    }
  }

  if (typeof value === "number") {
    const minimum = Number(schema.minimum);
    const maximum = Number(schema.maximum);
    if (Number.isFinite(minimum) && value < minimum)
      errors.push(`${path} must be >= ${minimum}`);
    if (Number.isFinite(maximum) && value > maximum)
      errors.push(`${path} must be <= ${maximum}`);
  }

  if (Array.isArray(value)) {
    const minItems = Number(schema.minItems);
    const maxItems = Number(schema.maxItems);
    if (Number.isFinite(minItems) && value.length < minItems)
      errors.push(`${path} must contain at least ${minItems} item(s)`);
    if (Number.isFinite(maxItems) && value.length > maxItems)
      errors.push(`${path} must contain at most ${maxItems} item(s)`);
    if (schema.items && typeof schema.items === "object") {
      value.forEach((item, index) =>
        validateNode(
          schema.items as JsonSchema,
          item,
          `${path}[${index}]`,
          errors,
        ),
      );
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const properties =
      schema.properties && typeof schema.properties === "object"
        ? (schema.properties as Record<string, JsonSchema>)
        : {};
    const required = Array.isArray(schema.required)
      ? schema.required.filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    for (const key of required) {
      if (
        !(key in record) ||
        record[key] === undefined ||
        record[key] === null
      ) {
        errors.push(`${path}.${key} is required`);
      }
    }
    for (const [key, child] of Object.entries(properties)) {
      if (record[key] !== undefined)
        validateNode(child, record[key], `${path}.${key}`, errors);
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(record)) {
        if (!(key in properties))
          errors.push(`${path}.${key} is not supported`);
      }
    }
  }
}

 
export function validateToolArguments(
  schema: Record<string, unknown> | undefined,
  input: Record<string, unknown>,
): ToolValidationResult {
  if (!schema || typeof schema !== "object") return { ok: true, errors: [] };
  const errors: string[] = [];
  validateNode(schema, input, "arguments", errors);
  return { ok: errors.length === 0, errors: errors.slice(0, 8) };
}
