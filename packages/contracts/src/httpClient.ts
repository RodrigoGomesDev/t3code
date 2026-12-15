import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";

export const HttpClientMethod = Schema.Literals([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);
export type HttpClientMethod = typeof HttpClientMethod.Type;

export const HttpClientHeader = Schema.Struct({
  name: Schema.String,
  value: Schema.String,
  enabled: Schema.Boolean,
});
export type HttpClientHeader = typeof HttpClientHeader.Type;

export const HttpClientRequestSpec = Schema.Struct({
  method: HttpClientMethod,
  url: Schema.String,
  headers: Schema.Array(HttpClientHeader),
  body: Schema.String,
});
export type HttpClientRequestSpec = typeof HttpClientRequestSpec.Type;

export const HttpClientSendInput = Schema.Struct({
  request: HttpClientRequestSpec,
});
export type HttpClientSendInput = typeof HttpClientSendInput.Type;

export const HttpClientSendResult = Schema.Union([
  Schema.TaggedStruct("Response", {
    status: Schema.Number,
    headers: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
    body: Schema.String,
    /** Total body size in bytes; `body` holds at most the first `HTTP_CLIENT_MAX_BODY_BYTES`. */
    bodyBytes: Schema.Number,
    bodyTruncated: Schema.Boolean,
    durationMs: Schema.Number,
  }),
  Schema.TaggedStruct("Failed", {
    message: Schema.String,
    timedOut: Schema.Boolean,
  }),
]);
export type HttpClientSendResult = typeof HttpClientSendResult.Type;

export const HTTP_CLIENT_MAX_BODY_BYTES = 2 * 1024 * 1024;

export const HttpClientSavedRequest = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  request: HttpClientRequestSpec,
});
export type HttpClientSavedRequest = typeof HttpClientSavedRequest.Type;

/** A project's saved requests, stored and replaced as one document. */
export const HttpClientCollection = Schema.Struct({
  requests: Schema.Array(HttpClientSavedRequest),
});
export type HttpClientCollection = typeof HttpClientCollection.Type;

export const HttpClientGetCollectionInput = Schema.Struct({ projectId: ProjectId });
export type HttpClientGetCollectionInput = typeof HttpClientGetCollectionInput.Type;

export const HttpClientSaveCollectionInput = Schema.Struct({
  projectId: ProjectId,
  collection: HttpClientCollection,
});
export type HttpClientSaveCollectionInput = typeof HttpClientSaveCollectionInput.Type;

export class HttpClientStorageError extends Schema.TaggedError<HttpClientStorageError>()(
  "HttpClientStorageError",
  { cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return "Could not read or save this project's requests.";
  }
}
