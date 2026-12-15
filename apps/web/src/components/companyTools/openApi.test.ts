import { describe, expect, it } from "vite-plus/test";

import { fillPath, parseOpenApi } from "./openApi";

describe("parseOpenApi", () => {
  it("lists endpoints with a body example built from the request schema", () => {
    const endpoints = parseOpenApi(
      JSON.stringify({
        openapi: "3.0.0",
        security: [{ bearer: [] }],
        paths: {
          "/v1/companies/{id}": {
            get: { summary: "Get company", tags: ["companies"] },
            patch: {
              tags: ["companies"],
              requestBody: {
                content: {
                  "application/json": { schema: { $ref: "#/components/schemas/Update" } },
                },
              },
            },
          },
          "/health": { get: { security: [] } },
        },
        components: {
          schemas: {
            Update: {
              type: "object",
              properties: {
                name: { type: "string", example: "Acme" },
                active: { type: "boolean" },
                tags: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
      }),
    );
    expect(endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`)).toEqual([
      "GET /health",
      "GET /v1/companies/{id}",
      "PATCH /v1/companies/{id}",
    ]);
    expect(JSON.parse(endpoints[2]?.bodyExample ?? "")).toEqual({
      name: "Acme",
      active: false,
      tags: [""],
    });
    expect(endpoints[0]?.requiresAuth).toBe(false);
    expect(endpoints[1]?.requiresAuth).toBe(true);
  });

  it("ignores documents that are not OpenAPI", () => {
    expect(parseOpenApi("<html>")).toEqual([]);
    expect(fillPath("/v1/users/{userId}/posts/{id}")).toBe("/v1/users/:userId/posts/:id");
  });
});
