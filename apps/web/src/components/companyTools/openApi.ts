import type { HttpClientMethod } from "@t3tools/contracts";

export interface ApiEndpoint {
  readonly method: HttpClientMethod;
  readonly path: string;
  readonly summary: string;
  readonly tag: string;
  /** A JSON body built from the request schema, ready to edit. Empty when there is none. */
  readonly bodyExample: string;
  readonly requiresAuth: boolean;
}

const METHODS = new Set<HttpClientMethod>([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

type Json =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };
type JsonObject = { readonly [key: string]: Json };

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const resolveRef = (document: JsonObject, value: Json | undefined): Json | undefined => {
  if (!isObject(value) || typeof value.$ref !== "string") return value;
  let current: Json | undefined = document;
  for (const part of value.$ref.replace(/^#\//, "").split("/")) {
    current = isObject(current)
      ? current[part.replaceAll("~1", "/").replaceAll("~0", "~")]
      : undefined;
  }
  return current;
};

/** A plausible value for a schema, so the body opens filled in instead of blank. */
export const exampleFor = (document: JsonObject, raw: Json | undefined, depth = 0): Json => {
  const schema = resolveRef(document, raw);
  if (!isObject(schema) || depth > 6) return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0] ?? null;
  const composed = schema.allOf ?? schema.oneOf ?? schema.anyOf;
  if (Array.isArray(composed)) {
    const parts = composed.map((part) => exampleFor(document, part, depth + 1));
    const objects = parts.filter(isObject);
    if (objects.length > 0) return Object.assign({}, ...objects);
    return parts[0] ?? null;
  }
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "object" || isObject(schema.properties)) {
    const properties = isObject(schema.properties) ? schema.properties : {};
    return Object.fromEntries(
      Object.entries(properties).map(([key, value]) => [
        key,
        exampleFor(document, value, depth + 1),
      ]),
    );
  }
  if (type === "array") return [exampleFor(document, schema.items, depth + 1)];
  if (type === "integer" || type === "number") return 0;
  if (type === "boolean") return false;
  if (type === "string") {
    if (schema.format === "date-time") return "2026-01-01T00:00:00.000Z";
    if (schema.format === "date") return "2026-01-01";
    if (schema.format === "email") return "user@example.com";
    if (schema.format === "uuid") return "00000000-0000-0000-0000-000000000000";
    return "";
  }
  return null;
};

/** Reads an OpenAPI 3 (or Swagger 2) document into a flat, sorted list of endpoints. */
export const parseOpenApi = (text: string): ReadonlyArray<ApiEndpoint> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isObject(parsed) || !isObject(parsed.paths)) return [];
  const document = parsed;
  const globalAuth = Array.isArray(document.security) && document.security.length > 0;
  const endpoints: ApiEndpoint[] = [];
  for (const [path, item] of Object.entries(parsed.paths)) {
    if (!isObject(item)) continue;
    for (const [rawMethod, operation] of Object.entries(item)) {
      const method = rawMethod.toUpperCase() as HttpClientMethod;
      if (!METHODS.has(method) || !isObject(operation)) continue;
      const body = resolveRef(document, operation.requestBody);
      const content = isObject(body) && isObject(body.content) ? body.content : undefined;
      const json =
        content?.["application/json"] ?? (content ? Object.values(content)[0] : undefined);
      const swagger2Body = Array.isArray(operation.parameters)
        ? operation.parameters.find((parameter) => isObject(parameter) && parameter.in === "body")
        : undefined;
      const schema = isObject(json)
        ? json.schema
        : isObject(swagger2Body)
          ? swagger2Body.schema
          : undefined;
      const example = schema === undefined ? null : exampleFor(document, schema);
      const tags = Array.isArray(operation.tags) ? operation.tags : [];
      endpoints.push({
        method,
        path,
        summary:
          typeof operation.summary === "string"
            ? operation.summary
            : typeof operation.operationId === "string"
              ? operation.operationId
              : "",
        tag: typeof tags[0] === "string" ? tags[0] : "",
        bodyExample: example === null ? "" : JSON.stringify(example, null, 2),
        requiresAuth: Array.isArray(operation.security)
          ? operation.security.length > 0
          : globalAuth,
      });
    }
  }
  return endpoints.toSorted(
    (a, b) =>
      a.tag.localeCompare(b.tag) ||
      a.path.localeCompare(b.path) ||
      a.method.localeCompare(b.method),
  );
};

/** Fills `{id}`-style path parameters with a visible placeholder the user replaces. */
export const fillPath = (path: string) => path.replace(/\{([^}]+)\}/g, ":$1");
