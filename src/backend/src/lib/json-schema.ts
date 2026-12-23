// The subset of JSON Schema the built-in agents use: type, required, properties,
// items and enum. Returns a description of the first problem, or null.
export function schemaError(schema: Record<string, any>, value: unknown, path = 'input'): string | null {
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (schema.type && schema.type !== actual) return `${path} must be ${schema.type}, got ${actual}`;
  if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of: ${schema.enum.join(', ')}`;
  if (actual === 'array' && schema.items) {
    for (const [index, item] of (value as unknown[]).entries()) {
      const error = schemaError(schema.items, item, `${path}[${index}]`);
      if (error) return error;
    }
  }
  if (actual === 'object') {
    const object = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (object[key] === undefined) return `${path}.${key} is required`;
    for (const [key, child] of Object.entries<Record<string, any>>(schema.properties ?? {})) {
      if (object[key] === undefined) continue;
      const error = schemaError(child, object[key], `${path}.${key}`);
      if (error) return error;
    }
  }
  return null;
}

// Models sometimes wrap JSON in a code fence even when told not to.
export function parseModelJson(text: string): Record<string, any> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const value = JSON.parse(cleaned);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
