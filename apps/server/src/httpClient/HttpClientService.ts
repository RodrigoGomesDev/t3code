import {
  HTTP_CLIENT_MAX_BODY_BYTES,
  HttpClientCollection,
  HttpClientStorageError,
  type HttpClientSendInput,
  type HttpClientSendResult,
  type ProjectId,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest } from "effect/http";

const SEND_TIMEOUT = "60 seconds";
const BODYLESS_METHODS = new Set(["GET", "HEAD"]);

export class HttpClientService extends Context.Service<
  HttpClientService,
  {
    readonly send: (input: HttpClientSendInput) => Effect.Effect<HttpClientSendResult>;
    readonly getCollection: (
      projectId: ProjectId,
    ) => Effect.Effect<HttpClientCollection, HttpClientStorageError>;
    readonly saveCollection: (input: {
      readonly projectId: ProjectId;
      readonly collection: HttpClientCollection;
    }) => Effect.Effect<void, HttpClientStorageError>;
  }
>()("t3/httpClient/HttpClientService") {}

const decodeCollection = Schema.decodeUnknownEffect(Schema.fromJsonString(HttpClientCollection));
const encodeCollection = Schema.encodeEffect(Schema.fromJsonString(HttpClientCollection));

type BodyAccumulator = {
  readonly chunks: ReadonlyArray<Uint8Array>;
  readonly kept: number;
  readonly total: number;
};

const keepChunk = (acc: BodyAccumulator, chunk: Uint8Array): BodyAccumulator => {
  const room = HTTP_CLIENT_MAX_BODY_BYTES - acc.kept;
  const slice = room > 0 ? chunk.subarray(0, room) : undefined;
  return {
    chunks: slice === undefined ? acc.chunks : [...acc.chunks, slice],
    kept: acc.kept + (slice?.byteLength ?? 0),
    total: acc.total + chunk.byteLength,
  };
};

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Created here, not in Migrations.ts, so a fork's table never takes a migration id upstream will use.
  yield* sql`
    CREATE TABLE IF NOT EXISTS http_client_collections (
      project_id TEXT PRIMARY KEY,
      document TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) WITHOUT ROWID
  `.pipe(Effect.orDie);
  const http = HttpClient.withScope(yield* HttpClient.HttpClient);

  const send = Effect.fn("HttpClientService.send")(function* ({ request }: HttpClientSendInput) {
    const headers: Record<string, string> = {};
    for (const header of request.headers) {
      const name = header.name.trim();
      if (header.enabled && name !== "") headers[name] = header.value;
    }
    const hasBody = !BODYLESS_METHODS.has(request.method) && request.body !== "";
    const outgoing = HttpClientRequest.make(request.method)(request.url.trim()).pipe(
      (req) => (hasBody ? HttpClientRequest.bodyText(req, request.body) : req),
      HttpClientRequest.setHeaders(headers),
    );
    const startedAt = yield* Clock.currentTimeMillis;
    const result = yield* http.execute(outgoing).pipe(
      Effect.flatMap((response) =>
        Stream.runFold(
          response.stream,
          (): BodyAccumulator => ({ chunks: [], kept: 0, total: 0 }),
          keepChunk,
        ).pipe(Effect.map((body) => ({ response, body }))),
      ),
      Effect.scoped,
      // Keep URLs and credentials the user typed out of spans.
      Effect.withTracerEnabled(false),
      Effect.timeoutOption(SEND_TIMEOUT),
      Effect.result,
    );
    if (result._tag === "Failure") {
      return { _tag: "Failed", message: result.failure.message, timedOut: false } as const;
    }
    if (Option.isNone(result.success)) {
      return { _tag: "Failed", message: "No response after 60 seconds", timedOut: true } as const;
    }
    const { response, body } = result.success.value;
    const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
    return {
      _tag: "Response",
      status: response.status,
      headers: Object.entries(response.headers).map(([name, value]) => ({ name, value })),
      body: Buffer.concat(body.chunks).toString("utf8"),
      bodyBytes: body.total,
      bodyTruncated: body.total > body.kept,
      durationMs,
    } as const;
  });

  const getCollection = Effect.fn("HttpClientService.getCollection")(
    function* (projectId: ProjectId) {
      const rows = yield* sql<{ readonly document: string }>`
      SELECT document FROM http_client_collections WHERE project_id = ${projectId}
    `;
      const row = rows[0];
      if (row === undefined) return { requests: [] };
      return yield* decodeCollection(row.document);
    },
    Effect.mapError((cause) => new HttpClientStorageError({ cause })),
  );

  const saveCollection = Effect.fn("HttpClientService.saveCollection")(
    function* ({
      projectId,
      collection,
    }: {
      readonly projectId: ProjectId;
      readonly collection: HttpClientCollection;
    }) {
      const document = yield* encodeCollection(collection);
      const updatedAt = DateTime.formatIso(yield* DateTime.now);
      yield* sql`
        INSERT INTO http_client_collections (project_id, document, updated_at)
        VALUES (${projectId}, ${document}, ${updatedAt})
        ON CONFLICT (project_id) DO UPDATE SET
          document = excluded.document,
          updated_at = excluded.updated_at
      `;
    },
    Effect.mapError((cause) => new HttpClientStorageError({ cause })),
  );

  return HttpClientService.of({ send, getCollection, saveCollection });
});

export const layer = Layer.effect(HttpClientService, make);
