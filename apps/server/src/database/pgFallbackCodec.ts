import { PgTypes } from "@effect/sql-pg";
import * as Result from "effect/Result";

/**
 * The driver reads every result in PostgreSQL's binary format, and a type it has no codec for
 * (an enum array, a composite, an extension type) fails the whole query. The database browser
 * only shows values, so this codec turns any such value into something readable instead.
 */

const MAX_DIMENSIONS = 6;
const utf8 = new TextDecoder("utf-8", { fatal: true });

const asText = (bytes: Uint8Array): string | undefined => {
  if (bytes.includes(0)) return undefined;
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
};

const hex = (bytes: Uint8Array) =>
  `\\x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Splits `[len int32][bytes]` items (len -1 is NULL); undefined unless they fill `bytes` exactly. */
const readItems = (
  bytes: Uint8Array,
  start: number,
  count: number,
  withOid: boolean,
): Array<{ oid: number; value: Uint8Array | null }> | undefined => {
  const data = view(bytes);
  const items: Array<{ oid: number; value: Uint8Array | null }> = [];
  let offset = start;
  for (let index = 0; index < count; index++) {
    let oid = 0;
    if (withOid) {
      if (offset + 4 > bytes.length) return undefined;
      oid = data.getUint32(offset);
      offset += 4;
    }
    if (offset + 4 > bytes.length) return undefined;
    const size = data.getInt32(offset);
    offset += 4;
    if (size === -1) {
      items.push({ oid, value: null });
      continue;
    }
    if (size < 0 || offset + size > bytes.length) return undefined;
    items.push({ oid, value: bytes.subarray(offset, offset + size) });
    offset += size;
  }
  return offset === bytes.length ? items : undefined;
};

const decodeValue = (
  value: Uint8Array | null,
  oid: number,
  registry: PgTypes.Registry,
): unknown => {
  if (value === null) return null;
  const decoded = PgTypes.decode(value, oid, 1, registry);
  return Result.isSuccess(decoded) ? decoded.success : readable(value, registry);
};

/** A binary array: ndim, flags, element OID, then (length, lower bound) per dimension. */
const readArray = (bytes: Uint8Array, registry: PgTypes.Registry): unknown[] | undefined => {
  if (bytes.length < 12) return undefined;
  const data = view(bytes);
  const dimensions = data.getInt32(0);
  const flags = data.getInt32(4);
  const elementOid = data.getUint32(8);
  if (dimensions < 0 || dimensions > MAX_DIMENSIONS || (flags !== 0 && flags !== 1)) {
    return undefined;
  }
  if (dimensions === 0) return bytes.length === 12 ? [] : undefined;
  if (bytes.length < 12 + dimensions * 8) return undefined;
  const lengths: number[] = [];
  let total = 1;
  for (let index = 0; index < dimensions; index++) {
    const length = data.getInt32(12 + index * 8);
    if (length < 0) return undefined;
    lengths.push(length);
    total *= length;
  }
  const items = readItems(bytes, 12 + dimensions * 8, total, false);
  if (items === undefined) return undefined;
  const values = items.map((item) => decodeValue(item.value, elementOid, registry));
  const nest = (level: number, from: number): unknown[] => {
    const length = lengths[level] ?? 0;
    if (level === lengths.length - 1) return values.slice(from, from + length);
    const stride = lengths.slice(level + 1).reduce((product, size) => product * size, 1);
    return Array.from({ length }, (_, index) => nest(level + 1, from + index * stride));
  };
  return nest(0, 0);
};

/** A binary record: field count, then (OID, length, bytes) per field. */
const readRecord = (bytes: Uint8Array, registry: PgTypes.Registry): unknown[] | undefined => {
  if (bytes.length < 4) return undefined;
  const count = view(bytes).getInt32(0);
  if (count < 0 || count > 1_600) return undefined;
  const items = readItems(bytes, 4, count, true);
  return items?.map((item) => decodeValue(item.value, item.oid, registry));
};

/** Text when the bytes are text (PostgreSQL text never holds a NUL), else an array, record or hex. */
export const readable = (bytes: Uint8Array, registry: PgTypes.Registry): unknown =>
  asText(bytes) ?? readArray(bytes, registry) ?? readRecord(bytes, registry) ?? hex(bytes);

export const fallbackCodec = (registry: PgTypes.Registry): PgTypes.Codec<unknown> => ({
  decode: (bytes) => Result.succeed(readable(bytes, registry)),
  encode: () =>
    Result.fail(new PgTypes.CodecError({ message: "Values of this type cannot be sent." })),
});

/** User-defined types (enums, composites, domains, extensions) and their arrays. */
export const USER_TYPES_SQL = "SELECT oid::int AS oid FROM pg_catalog.pg_type WHERE oid >= 16384";

/** A registry whose `add` makes the listed OIDs read with the fallback codec. */
export const makeFallbackRegistry = () => {
  const registry = PgTypes.makeRegistry();
  const codec = fallbackCodec(registry);
  return {
    registry,
    add: (oids: Iterable<number>) => {
      for (const oid of oids) registry.register(oid, codec);
    },
  };
};

export const isCodecFailure = (message: string) => message.includes("no codec is registered");
