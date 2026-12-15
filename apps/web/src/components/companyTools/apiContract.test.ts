import { describe, expect, it } from "vite-plus/test";

import {
  type ContractLabels,
  contractMarkdown,
  contractOpenApi,
  contractTypeScript,
  filterOperations,
  operationTypeName,
  parseContract,
  schemaToTs,
  typeName,
} from "./apiContract";

const document = {
  openapi: "3.0.0",
  info: { title: "Shop API", version: "1.2.0" },
  security: [{ bearer: [] }],
  paths: {
    "/users/{id}": {
      parameters: [{ name: "id", in: "path", schema: { type: "string", format: "uuid" } }],
      get: {
        tags: ["users"],
        summary: "Get a user",
        parameters: [{ name: "expand", in: "query", schema: { type: "boolean" } }],
        responses: {
          "200": {
            description: "The user",
            content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
          },
          "404": { description: "Not found" },
        },
      },
      patch: {
        tags: ["users"],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/UpdateUser.Dto" } },
          },
        },
        responses: { "204": { description: "Updated" } },
      },
    },
    "/health": { get: { security: [], responses: { "200": { description: "OK" } } } },
  },
  components: {
    schemas: {
      User: {
        type: "object",
        description: "A person who can sign in.",
        required: ["id", "role"],
        properties: {
          id: { type: "string" },
          role: { $ref: "#/components/schemas/Role" },
          nickname: { type: "string", nullable: true, description: "Shown in the app." },
          tags: { type: "array", items: { type: "string" } },
        },
      },
      Role: { type: "string", enum: ["admin", "member"] },
      "UpdateUser.Dto": {
        type: "object",
        properties: { nickname: { type: "string", example: "rô" } },
      },
      Unused: { type: "object", properties: { x: { type: "integer" } } },
    },
  },
};
const raw = JSON.stringify(document);

const labels: ContractLabels = {
  baseUrl: "Base URL",
  auth: "Auth",
  authNote: "send the login token",
  deprecated: "deprecated",
  parameters: "Parameters",
  name: "Name",
  location: "In",
  type: "Type",
  required: "Required",
  description: "Description",
  yes: "yes",
  no: "no",
  body: "Body",
  example: "Example",
  responses: "Responses",
  types: "Types",
  untagged: "Other",
};

describe("schemaToTs", () => {
  it("writes unions, nullables, arrays and records", () => {
    expect(schemaToTs({ type: "string", enum: ["a", "b"] })).toBe('"a" | "b"');
    expect(schemaToTs({ type: ["integer", "null"] })).toBe("number | null");
    expect(
      schemaToTs({ type: "array", items: { oneOf: [{ type: "string" }, { type: "number" }] } }),
    ).toBe("(string | number)[]");
    expect(schemaToTs({ type: "object", additionalProperties: { type: "number" } })).toBe(
      "{\n  [key: string]: number;\n}",
    );
    expect(schemaToTs({ type: "object" })).toBe("Record<string, unknown>");
  });

  it("names references and collects them", () => {
    const refs = new Set<string>();
    expect(schemaToTs({ $ref: "#/definitions/order-item" }, refs)).toBe("OrderItem");
    expect([...refs]).toEqual(["OrderItem"]);
  });
});

describe("parseContract", () => {
  const contract = parseContract(raw);

  it("reads operations with params, body and responses", () => {
    expect(contract?.title).toBe("Shop API");
    const get = contract?.operations.find(
      (item) => item.method === "GET" && item.path === "/users/{id}",
    );
    expect(get?.params).toEqual([
      { name: "id", in: "path", required: true, type: "string", description: "" },
      { name: "expand", in: "query", required: false, type: "boolean", description: "" },
    ]);
    expect(get?.requiresAuth).toBe(true);
    expect(get?.responses.map((response) => [response.status, response.type])).toEqual([
      ["200", "User"],
      ["404", null],
    ]);
    expect(get?.typeNames).toEqual(["Role", "User"]);
    const patch = contract?.operations.find((item) => item.method === "PATCH");
    expect(patch?.body).toMatchObject({ required: true, type: "UpdateUserDto" });
    expect(patch?.body?.example).toContain('"nickname": "rô"');
    const health = contract?.operations.find((item) => item.path === "/health");
    expect(health?.requiresAuth).toBe(false);
  });

  it("declares named types with their docs", () => {
    const user = contract?.types.find((type) => type.name === "User");
    expect(user?.definition).toBe(
      [
        "/** A person who can sign in. */",
        "export interface User {",
        "  id: string;",
        "  role: Role;",
        "  /** Shown in the app. */",
        "  nickname?: string | null;",
        "  tags?: string[];",
        "}",
      ].join("\n"),
    );
    expect(contract?.types.find((type) => type.name === "Role")?.definition).toBe(
      'export type Role = "admin" | "member";',
    );
  });

  it("is null for text that is not an OpenAPI document", () => {
    expect(parseContract("<html>")).toBeNull();
    expect(parseContract("{}")).toBeNull();
  });
});

describe("exports", () => {
  const contract = parseContract(raw);
  if (contract === null) throw new Error("fixture");
  const users = filterOperations(contract.operations, "USERS");

  it("filters by path, summary or tag", () => {
    expect(users.map((item) => item.method)).toEqual(["GET", "PATCH"]);
    expect(filterOperations(contract.operations, "")).toHaveLength(3);
  });

  it("builds TypeScript with only the types in use", () => {
    const ts = contractTypeScript(contract, users);
    expect(ts).toContain("export interface User {");
    expect(ts).toContain("export type GetUsersByIdResponse = User;");
    expect(ts).toContain("export type PatchUsersByIdBody = UpdateUserDto;");
    expect(ts).not.toContain("Unused");
  });

  it("builds Markdown grouped by tag", () => {
    const md = contractMarkdown({ contract, operations: users, baseUrl: "http://api", labels });
    expect(md).toContain("# Shop API (1.2.0)");
    expect(md).toContain("Base URL: `http://api`");
    expect(md).toContain("## users");
    expect(md).toContain("### `GET /users/{id}`: Get a user");
    expect(md).toContain("| `expand` | query | `boolean` | no |  |");
    expect(md).toContain("## Types");
    expect(md).not.toContain("/health");
  });

  it("cuts the OpenAPI document down to the chosen operations", () => {
    const cut = JSON.parse(contractOpenApi(raw, users.slice(0, 1)));
    expect(Object.keys(cut.paths)).toEqual(["/users/{id}"]);
    expect(Object.keys(cut.paths["/users/{id}"])).toEqual(["parameters", "get"]);
    expect(cut.components.schemas.User).toBeDefined();
  });

  it("names operation aliases from method and path", () => {
    expect(operationTypeName({ method: "POST", path: "/v1/orders/{orderId}/items" })).toBe(
      "PostV1OrdersByOrderIdItems",
    );
    expect(typeName("2fa-code")).toBe("T2faCode");
  });
});
