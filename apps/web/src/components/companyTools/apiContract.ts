// The contract of an API read from its OpenAPI document: what a frontend needs to call it.
import type { HttpClientMethod } from "@t3tools/contracts";

import { exampleFor } from "./openApi";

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

const text = (value: Json | undefined) => (typeof value === "string" ? value : "");

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export type ParamLocation = "path" | "query" | "header" | "cookie";

export interface ContractParam {
  readonly name: string;
  readonly in: ParamLocation;
  readonly required: boolean;
  readonly type: string;
  readonly description: string;
}

export interface ContractBody {
  readonly contentType: string;
  readonly required: boolean;
  readonly type: string;
  readonly example: string;
}

export interface ContractResponse {
  readonly status: string;
  readonly description: string;
  /** Null when the response has no body schema. */
  readonly type: string | null;
  readonly example: string;
}

export interface ContractOperation {
  readonly method: HttpClientMethod;
  readonly path: string;
  readonly summary: string;
  readonly description: string;
  readonly tag: string;
  readonly deprecated: boolean;
  readonly requiresAuth: boolean;
  readonly params: ReadonlyArray<ContractParam>;
  readonly body: ContractBody | null;
  readonly responses: ReadonlyArray<ContractResponse>;
  /** Named types this operation uses, directly or through other types. */
  readonly typeNames: ReadonlyArray<string>;
}

export interface ContractType {
  readonly name: string;
  readonly definition: string;
}

export interface ApiContract {
  readonly title: string;
  readonly version: string;
  readonly operations: ReadonlyArray<ContractOperation>;
  readonly types: ReadonlyArray<ContractType>;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** A TypeScript-safe name for a schema key like `User.Dto` or `user-dto`. */
export const typeName = (key: string) => {
  const cleaned = key.replace(/[^\w$]+(.)?/g, (_, next: string | undefined) =>
    next === undefined ? "" : next.toUpperCase(),
  );
  const name = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return name === "" ? "T" : /^\d/.test(name) ? `T${name}` : name;
};

const refName = (ref: string) => {
  const match = /^#\/(?:components\/schemas|definitions)\/(.+)$/.exec(ref);
  return match?.[1] === undefined ? null : typeName(match[1].replaceAll("~1", "/"));
};

const propertyKey = (key: string) => (IDENTIFIER.test(key) ? key : JSON.stringify(key));

const docComment = (description: string, indent: string) => {
  const lines = description.trim().split(/\r?\n/);
  if (lines.length === 0 || lines[0] === "") return "";
  if (lines.length === 1) return `${indent}/** ${lines[0]?.replaceAll("*/", "*\\/")} */\n`;
  return `${indent}/**\n${lines.map((line) => `${indent} * ${line.replaceAll("*/", "*\\/")}`).join("\n")}\n${indent} */\n`;
};

const wrapForArray = (type: string) =>
  /[|&\s]/.test(type) && !type.startsWith("{") ? `(${type})` : type;

/** The TypeScript type of a JSON schema. `refs` collects the named types it points at. */
export const schemaToTs = (
  schema: Json | undefined,
  refs: Set<string> = new Set(),
  indent = "",
  depth = 0,
): string => {
  if (!isObject(schema) || depth > 12) return "unknown";
  if (typeof schema.$ref === "string") {
    const name = refName(schema.$ref);
    if (name === null) return "unknown";
    refs.add(name);
    return name;
  }
  const nullable = schema.nullable === true;
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const withNull = (type: string) => (nullable || types.includes("null") ? `${type} | null` : type);
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return withNull(schema.enum.map((value) => JSON.stringify(value)).join(" | "));
  }
  if ("const" in schema) return withNull(JSON.stringify(schema.const));
  const next = (value: Json | undefined) => schemaToTs(value, refs, indent, depth + 1);
  if (Array.isArray(schema.allOf)) {
    return withNull(schema.allOf.map(next).join(" & "));
  }
  const union = schema.oneOf ?? schema.anyOf;
  if (Array.isArray(union)) return withNull(union.map(next).join(" | "));
  const type = types.find((item) => item !== "null");
  if (type === "array") return withNull(`${wrapForArray(next(schema.items))}[]`);
  if (type === "object" || isObject(schema.properties)) {
    const properties = isObject(schema.properties) ? Object.entries(schema.properties) : [];
    const required = new Set(Array.isArray(schema.required) ? schema.required : []);
    const inner = `${indent}  `;
    const lines = properties.map(([key, value]) => {
      const description = isObject(value) ? text(value.description) : "";
      const optional = required.has(key) ? "" : "?";
      return `${docComment(description, inner)}${inner}${propertyKey(key)}${optional}: ${schemaToTs(value, refs, inner, depth + 1)};`;
    });
    const extra = schema.additionalProperties;
    if (isObject(extra) || extra === true) {
      lines.push(
        `${inner}[key: string]: ${extra === true ? "unknown" : schemaToTs(extra, refs, inner, depth + 1)};`,
      );
    }
    if (lines.length === 0) return withNull("Record<string, unknown>");
    return withNull(`{\n${lines.join("\n")}\n${indent}}`);
  }
  if (type === "integer" || type === "number") return withNull("number");
  if (type === "boolean") return withNull("boolean");
  if (type === "string") return withNull(schema.format === "binary" ? "Blob" : "string");
  return withNull("unknown");
};

const resolve = (document: JsonObject, value: Json | undefined): Json | undefined => {
  let current = value;
  for (let hops = 0; hops < 8 && isObject(current) && typeof current.$ref === "string"; hops++) {
    let target: Json | undefined = document;
    for (const part of current.$ref.replace(/^#\//, "").split("/")) {
      target = isObject(target)
        ? target[part.replaceAll("~1", "/").replaceAll("~0", "~")]
        : undefined;
    }
    current = target;
  }
  return current;
};

const pickContent = (content: Json | undefined) => {
  if (!isObject(content)) return null;
  const entries = Object.entries(content);
  const json = entries.find(([type]) => /json/i.test(type)) ?? entries[0];
  return json === undefined ? null : { contentType: json[0], media: json[1] };
};

const exampleText = (document: JsonObject, schema: Json | undefined, media?: Json) => {
  if (isObject(media) && media.example !== undefined) {
    return JSON.stringify(media.example, null, 2);
  }
  if (schema === undefined) return "";
  return JSON.stringify(exampleFor(document, schema), null, 2);
};

/** All named types `roots` reach, following references between named types. */
const closeOverRefs = (roots: Iterable<string>, definitions: Map<string, Json>) => {
  const seen = new Set<string>();
  const pending = [...roots];
  while (pending.length > 0) {
    const name = pending.pop();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    const refs = new Set<string>();
    schemaToTs(definitions.get(name), refs);
    pending.push(...refs);
  }
  return [...seen].toSorted();
};

const paramType = (parameter: JsonObject, refs: Set<string>) =>
  // Swagger 2 puts the type on the parameter itself.
  schemaToTs(parameter.schema ?? parameter, refs);

/** Reads an OpenAPI 3 or Swagger 2 document. Null when the text is not one. */
export const parseContract = (raw: string): ApiContract | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(parsed) || !isObject(parsed.paths)) return null;
  const document = parsed;
  const info = isObject(document.info) ? document.info : {};
  const components = isObject(document.components) ? document.components : {};
  const schemas = isObject(components.schemas)
    ? components.schemas
    : isObject(document.definitions)
      ? document.definitions
      : {};
  const definitions = new Map<string, Json>(
    Object.entries(schemas).map(([key, value]) => [typeName(key), value]),
  );
  const globalAuth = Array.isArray(document.security) && document.security.length > 0;

  const operations: ContractOperation[] = [];
  const paths = isObject(document.paths) ? document.paths : {};
  for (const [path, rawItem] of Object.entries(paths)) {
    const item = resolve(document, rawItem);
    if (!isObject(item)) continue;
    const shared = Array.isArray(item.parameters) ? item.parameters : [];
    for (const [rawMethod, rawOperation] of Object.entries(item)) {
      const method = rawMethod.toUpperCase();
      if (!METHODS.has(method) || !isObject(rawOperation)) continue;
      const operation = rawOperation;
      const refs = new Set<string>();
      const own = Array.isArray(operation.parameters) ? operation.parameters : [];
      const byKey = new Map<string, JsonObject>();
      for (const candidate of [...shared, ...own]) {
        const parameter = resolve(document, candidate);
        if (!isObject(parameter) || typeof parameter.name !== "string") continue;
        byKey.set(`${text(parameter.in)}:${parameter.name}`, parameter);
      }
      const params: ContractParam[] = [];
      let swagger2Body: JsonObject | undefined;
      for (const parameter of byKey.values()) {
        const location = text(parameter.in);
        if (location === "body") {
          swagger2Body = parameter;
          continue;
        }
        if (!["path", "query", "header", "cookie"].includes(location)) continue;
        params.push({
          name: text(parameter.name),
          in: location as ParamLocation,
          required: parameter.required === true || location === "path",
          type: paramType(parameter, refs),
          description: text(parameter.description),
        });
      }

      let body: ContractBody | null = null;
      const requestBody = resolve(document, operation.requestBody);
      const content = isObject(requestBody) ? pickContent(requestBody.content) : null;
      if (content !== null && isObject(content.media)) {
        body = {
          contentType: content.contentType,
          required: isObject(requestBody) && requestBody.required === true,
          type: schemaToTs(content.media.schema, refs),
          example: exampleText(document, content.media.schema, content.media),
        };
      } else if (swagger2Body !== undefined) {
        body = {
          contentType: "application/json",
          required: swagger2Body.required === true,
          type: schemaToTs(swagger2Body.schema, refs),
          example: exampleText(document, swagger2Body.schema),
        };
      }

      const responses: ContractResponse[] = [];
      const rawResponses = isObject(operation.responses) ? operation.responses : {};
      for (const [status, rawResponse] of Object.entries(rawResponses)) {
        const response = resolve(document, rawResponse);
        if (!isObject(response)) continue;
        const media = pickContent(response.content);
        const schema =
          media !== null && isObject(media.media) ? media.media.schema : response.schema;
        const successful = /^2/.test(status);
        responses.push({
          status,
          description: text(response.description),
          type: schema === undefined ? null : schemaToTs(schema, refs),
          example:
            successful && schema !== undefined ? exampleText(document, schema, media?.media) : "",
        });
      }
      responses.sort((a, b) => a.status.localeCompare(b.status));

      const tags = Array.isArray(operation.tags) ? operation.tags : [];
      operations.push({
        method: method as HttpClientMethod,
        path,
        summary: text(operation.summary) || text(operation.operationId),
        description: text(operation.description),
        tag: typeof tags[0] === "string" ? tags[0] : "",
        deprecated: operation.deprecated === true,
        requiresAuth: Array.isArray(operation.security)
          ? operation.security.length > 0
          : globalAuth,
        params,
        body,
        responses,
        typeNames: closeOverRefs(refs, definitions),
      });
    }
  }

  const types: ContractType[] = [...definitions.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, schema]) => {
      const description = isObject(schema) ? text(schema.description) : "";
      const body = schemaToTs(schema, new Set());
      const declaration = body.startsWith("{\n")
        ? `export interface ${name} ${body}`
        : `export type ${name} = ${body};`;
      return { name, definition: `${docComment(description, "")}${declaration}` };
    });

  return {
    title: text(info.title) || "API",
    version: text(info.version),
    operations: operations.toSorted(
      (a, b) =>
        a.tag.localeCompare(b.tag) ||
        a.path.localeCompare(b.path) ||
        a.method.localeCompare(b.method),
    ),
    types,
  };
};

export const operationKey = (operation: Pick<ContractOperation, "method" | "path">) =>
  `${operation.method} ${operation.path}`;

/** Operations whose path, summary or tag contains `filter`, ignoring case. */
export const filterOperations = (operations: ReadonlyArray<ContractOperation>, filter: string) => {
  const needle = filter.trim().toLowerCase();
  return needle === ""
    ? operations
    : operations.filter(
        (operation) =>
          operation.path.toLowerCase().includes(needle) ||
          operation.summary.toLowerCase().includes(needle) ||
          operation.tag.toLowerCase().includes(needle),
      );
};

/** Named types the given operations use, in name order. */
export const typesFor = (contract: ApiContract, operations: ReadonlyArray<ContractOperation>) => {
  const names = new Set(operations.flatMap((operation) => operation.typeNames));
  return contract.types.filter((type) => names.has(type.name));
};

/** `PostUsersIdBody`-style name for an operation's own aliases. */
export const operationTypeName = (operation: Pick<ContractOperation, "method" | "path">) =>
  typeName(
    `${operation.method.toLowerCase()}-${operation.path
      .replace(/\{([^}]+)\}/g, "by-$1")
      .replace(/[^\w]+/g, "-")}`,
  );

const fence = (language: string, body: string) => {
  const ticks = body.includes("```") ? "````" : "```";
  return `${ticks}${language}\n${body}\n${ticks}`;
};

/** A `.ts` file with the named types and one body/response alias per operation. */
export const contractTypeScript = (
  contract: ApiContract,
  operations: ReadonlyArray<ContractOperation>,
) => {
  const header = `// ${contract.title}${contract.version ? ` ${contract.version}` : ""}\n// Generated from the API's OpenAPI document.\n`;
  const named = typesFor(contract, operations).map((type) => type.definition);
  const aliases = operations.flatMap((operation) => {
    const base = operationTypeName(operation);
    const lines: string[] = [];
    if (operation.body !== null) {
      lines.push(
        `/** ${operationKey(operation)} body */\nexport type ${base}Body = ${operation.body.type};`,
      );
    }
    const success = operation.responses.find(
      (response) => /^2/.test(response.status) && response.type !== null,
    );
    if (success?.type) {
      lines.push(
        `/** ${operationKey(operation)} ${success.status} */\nexport type ${base}Response = ${success.type};`,
      );
    }
    return lines;
  });
  return [header, ...named, ...aliases].join("\n\n").concat("\n");
};

/** Headings and phrases of the Markdown contract, in the reader's language. */
export interface ContractLabels {
  readonly baseUrl: string;
  readonly auth: string;
  readonly authNote: string;
  readonly deprecated: string;
  readonly parameters: string;
  readonly name: string;
  readonly location: string;
  readonly type: string;
  readonly required: string;
  readonly description: string;
  readonly yes: string;
  readonly no: string;
  readonly body: string;
  readonly example: string;
  readonly responses: string;
  readonly types: string;
  readonly untagged: string;
}

const cell = (value: string) => value.replace(/\r?\n/g, " ").replaceAll("|", "\\|");

/** A Markdown document of the given operations, grouped by tag, for a frontend to build on. */
export const contractMarkdown = (input: {
  readonly contract: ApiContract;
  readonly operations: ReadonlyArray<ContractOperation>;
  readonly baseUrl: string;
  readonly labels: ContractLabels;
}) => {
  const { contract, operations, labels } = input;
  const out: string[] = [`# ${contract.title}${contract.version ? ` (${contract.version})` : ""}`];
  if (input.baseUrl.trim() !== "") out.push(`${labels.baseUrl}: \`${input.baseUrl.trim()}\``);
  if (operations.some((operation) => operation.requiresAuth)) {
    out.push(`${labels.auth}: \`Authorization: Bearer <token>\` (${labels.authNote})`);
  }
  let tag: string | null = null;
  for (const operation of operations) {
    if (operation.tag !== tag) {
      tag = operation.tag;
      out.push(`## ${tag || labels.untagged}`);
    }
    const title = `### \`${operationKey(operation)}\`${operation.summary ? `: ${operation.summary}` : ""}`;
    out.push(operation.deprecated ? `${title} (${labels.deprecated})` : title);
    if (operation.description) out.push(operation.description);
    if (operation.requiresAuth) out.push(`🔒 ${labels.auth}`);
    if (operation.params.length > 0) {
      out.push(
        `**${labels.parameters}**`,
        [
          `| ${labels.name} | ${labels.location} | ${labels.type} | ${labels.required} | ${labels.description} |`,
          "| --- | --- | --- | --- | --- |",
          ...operation.params.map(
            (param) =>
              `| \`${param.name}\` | ${param.in} | \`${cell(param.type)}\` | ${param.required ? labels.yes : labels.no} | ${cell(param.description)} |`,
          ),
        ].join("\n"),
      );
    }
    if (operation.body !== null) {
      out.push(
        `**${labels.body}** (\`${operation.body.contentType}\`${operation.body.required ? `, ${labels.required.toLowerCase()}` : ""})`,
        fence("ts", operation.body.type),
      );
      if (operation.body.example !== "" && operation.body.example !== "null") {
        out.push(`${labels.example}:`, fence("json", operation.body.example));
      }
    }
    if (operation.responses.length > 0) {
      out.push(`**${labels.responses}**`);
      for (const response of operation.responses) {
        out.push(
          `- \`${response.status}\`${response.description ? ` ${response.description}` : ""}`,
        );
        if (response.type !== null) out.push(fence("ts", response.type));
        if (response.example !== "" && response.example !== "null") {
          out.push(`${labels.example}:`, fence("json", response.example));
        }
      }
    }
  }
  const types = typesFor(contract, operations);
  if (types.length > 0) {
    out.push(`## ${labels.types}`, fence("ts", types.map((type) => type.definition).join("\n\n")));
  }
  return `${out.join("\n\n")}\n`;
};

/** The OpenAPI document cut down to the given operations, for tools that read OpenAPI. */
export const contractOpenApi = (
  raw: string,
  operations: ReadonlyArray<Pick<ContractOperation, "method" | "path">>,
) => {
  const parsed: unknown = JSON.parse(raw);
  if (!isObject(parsed) || !isObject(parsed.paths)) return raw;
  const keep = new Set(operations.map(operationKey));
  const paths: Record<string, Json> = {};
  for (const [path, item] of Object.entries(parsed.paths)) {
    if (!isObject(item)) continue;
    const kept = Object.fromEntries(
      Object.entries(item).filter(
        ([method]) =>
          !METHODS.has(method.toUpperCase()) || keep.has(`${method.toUpperCase()} ${path}`),
      ),
    );
    if (Object.keys(kept).some((method) => METHODS.has(method.toUpperCase()))) {
      paths[path] = kept;
    }
  }
  return `${JSON.stringify({ ...parsed, paths }, null, 2)}\n`;
};
