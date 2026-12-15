// oxlint-disable effecttsgo/node-builtin-import -- a real node:http server is the far end of the requests under test.
import { assert, describe, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { FetchHttpClient } from "effect/http";
import * as NodeHttp from "node:http";

import * as HttpClientService from "./HttpClientService.ts";

const echoServer = Effect.acquireRelease(
  Effect.callback<NodeHttp.Server & { readonly url: string }>((resume) => {
    const server = NodeHttp.createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString()));
      request.on("end", () => {
        response.writeHead(201, { "content-type": "application/json", "x-echo": "yes" });
        response.end(
          JSON.stringify({ method: request.method, auth: request.headers.authorization, body }),
        );
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resume(Effect.succeed(Object.assign(server, { url: `http://127.0.0.1:${port}/items` })));
    });
  }),
  (server) => Effect.sync(() => server.close()),
);

const TestLayer = HttpClientService.layer.pipe(
  Layer.provideMerge(FetchHttpClient.layer),
  Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
);

describe("HttpClientService", () => {
  it.effect("sends enabled headers and the body, and reads the response", () =>
    Effect.gen(function* () {
      const server = yield* echoServer;
      const service = yield* HttpClientService.HttpClientService;
      const result = yield* service.send({
        request: {
          method: "POST",
          url: server.url,
          headers: [
            { name: "Authorization", value: "Bearer abc", enabled: true },
            { name: "X-Skipped", value: "no", enabled: false },
          ],
          body: '{"a":1}',
        },
      });
      assert.strictEqual(result._tag, "Response");
      if (result._tag !== "Response") return;
      assert.strictEqual(result.status, 201);
      assert.deepStrictEqual(JSON.parse(result.body), {
        method: "POST",
        auth: "Bearer abc",
        body: '{"a":1}',
      });
      assert.isTrue(result.headers.some((header) => header.name === "x-echo"));
      assert.isFalse(result.bodyTruncated);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("reports an unreachable host as a failure", () =>
    Effect.gen(function* () {
      const service = yield* HttpClientService.HttpClientService;
      const result = yield* service.send({
        request: { method: "GET", url: "http://127.0.0.1:1/", headers: [], body: "" },
      });
      assert.strictEqual(result._tag, "Failed");
    }).pipe(Effect.provide(TestLayer)),
  );

  it.effect("keeps each project's saved requests apart", () =>
    Effect.gen(function* () {
      const service = yield* HttpClientService.HttpClientService;
      const first = ProjectId.make("project-a");
      const second = ProjectId.make("project-b");
      const saved = {
        id: "1",
        name: "List items",
        request: { method: "GET" as const, url: "https://example.com", headers: [], body: "" },
      };
      assert.deepStrictEqual(yield* service.getCollection(first), { requests: [] });
      yield* service.saveCollection({ projectId: first, collection: { requests: [saved] } });
      yield* service.saveCollection({
        projectId: first,
        collection: { requests: [{ ...saved, name: "Renamed" }] },
      });
      assert.deepStrictEqual(yield* service.getCollection(first), {
        requests: [{ ...saved, name: "Renamed" }],
      });
      assert.deepStrictEqual(yield* service.getCollection(second), { requests: [] });
    }).pipe(Effect.provide(TestLayer)),
  );
});
