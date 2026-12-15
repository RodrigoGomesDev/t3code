import * as Digest from "effect/crypto/Digest";
import * as Mac from "effect/crypto/Mac";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import * as Schema from "effect/Schema";

export class AwsSecretError extends Schema.TaggedError<AwsSecretError>()("AwsSecretError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

const encodeBody = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Struct({ SecretId: Schema.String })),
);

export interface AwsCredentials {
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string | undefined;
}

const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

/**
 * Reads one secret's string through the Secrets Manager JSON API, signed with SigV4, so the
 * server needs neither the AWS SDK nor the AWS CLI.
 */
export const getSecretString = Effect.fn("AwsSecretsManager.getSecretString")(function* (
  credentials: AwsCredentials,
  secretId: string,
) {
  const digest = yield* Digest.Digest;
  const mac = yield* Mac.Mac;
  const http = yield* HttpClient.HttpClient;

  const hmac = (keyBytes: Uint8Array, data: string) =>
    Mac.key(Mac.hmacSha256, keyBytes).pipe(
      Effect.flatMap((key) => mac.sign(key, encoder.encode(data))),
    );

  const service = "secretsmanager";
  const host = `${service}.${credentials.region}.amazonaws.com`;
  const body = yield* encodeBody({ SecretId: secretId }).pipe(
    Effect.mapError((cause) => new AwsSecretError({ message: "Invalid secret name.", cause })),
  );
  const iso = DateTime.formatIso(yield* DateTime.now);
  const amzDate = `${iso.slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`;
  const date = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    "content-type": "application/x-amz-json-1.1",
    host,
    "x-amz-date": amzDate,
    "x-amz-target": "secretsmanager.GetSecretValue",
    ...(credentials.sessionToken ? { "x-amz-security-token": credentials.sessionToken } : {}),
  };
  const signedHeaders = Object.keys(headers).toSorted().join(";");
  const canonicalHeaders = Object.keys(headers)
    .toSorted()
    .map((name) => `${name}:${headers[name]}\n`)
    .join("");
  const bodyHash = yield* digest.digestHex(Digest.sha256, encoder.encode(body));
  const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaders, bodyHash].join("\n");
  const scope = `${date}/${credentials.region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    yield* digest.digestHex(Digest.sha256, encoder.encode(canonicalRequest)),
  ].join("\n");
  const kDate = yield* hmac(encoder.encode(`AWS4${credentials.secretAccessKey}`), date);
  const kRegion = yield* hmac(kDate, credentials.region);
  const kService = yield* hmac(kRegion, service);
  const kSigning = yield* hmac(kService, "aws4_request");
  const signature = hex(yield* hmac(kSigning, stringToSign));

  const { host: _host, ...sentHeaders } = headers;
  const response = yield* http.execute(
    HttpClientRequest.post(`https://${host}/`).pipe(
      HttpClientRequest.bodyText(body, "application/x-amz-json-1.1"),
      HttpClientRequest.setHeaders({
        ...sentHeaders,
        authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      }),
    ),
  );
  const payload = yield* response.json;
  if (response.status !== 200) {
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? String(payload.message)
        : `AWS answered ${response.status}`;
    return yield* new AwsSecretError({ message });
  }
  const secret =
    typeof payload === "object" && payload !== null && "SecretString" in payload
      ? payload.SecretString
      : undefined;
  if (typeof secret !== "string") {
    return yield* new AwsSecretError({ message: "The secret has no text value." });
  }
  return secret;
}, Effect.withTracerEnabled(false));
