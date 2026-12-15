import type { HttpClientCollection, HttpClientSavedRequest } from "@t3tools/contracts";

let requestSequence = 0;

/** Unique within a project's collection, which is all an id needs to be. */
export const newRequestId = (now: number) => {
  requestSequence += 1;
  return `${now.toString(36)}-${requestSequence.toString(36)}`;
};

export const upsertRequest = (
  collection: HttpClientCollection,
  saved: HttpClientSavedRequest,
): HttpClientCollection => {
  const request = {
    ...saved,
    request: {
      ...saved.request,
      headers: saved.request.headers.filter((header) => header.name.trim() !== ""),
    },
  };
  const exists = collection.requests.some((item) => item.id === request.id);
  return {
    requests: exists
      ? collection.requests.map((item) => (item.id === request.id ? request : item))
      : [...collection.requests, request],
  };
};

export const statusTone = (status: number) =>
  status >= 200 && status < 300 ? "success" : status >= 300 && status < 400 ? "redirect" : "error";

export const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Indents JSON bodies; anything else is shown as received. */
export const prettyBody = (
  body: string,
  headers: ReadonlyArray<{ readonly name: string; readonly value: string }>,
) => {
  const contentType = headers.find((header) => header.name.toLowerCase() === "content-type");
  const looksJson = contentType?.value.includes("json") ?? /^\s*[[{]/.test(body);
  if (!looksJson) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
};
