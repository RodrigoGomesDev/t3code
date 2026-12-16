import { describe, expect, it } from "@effect/vitest";
import * as Result from "effect/Result";

import { queryHint } from "./DatabaseService.ts";
import { fallbackCodec, isCodecFailure, makeFallbackRegistry } from "./pgFallbackCodec.ts";

const UNKNOWN_ENUM = 900_001;
const INT4 = 23;

const bytes = (...parts: ReadonlyArray<Uint8Array | number[]>) => {
  const chunks = parts.map((part) => Uint8Array.from(part));
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
};
const int32 = (value: number) => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value);
  return out;
};
const text = (value: string) => new TextEncoder().encode(value);
const item = (value: Uint8Array | null) =>
  value === null ? int32(-1) : bytes(int32(value.length), value);

const decode = (value: Uint8Array) => {
  const fallback = makeFallbackRegistry();
  fallback.add([UNKNOWN_ENUM]);
  return Result.getOrThrow(fallbackCodec(fallback.registry).decode(value));
};

describe("pgFallbackCodec", () => {
  it("reads text types as text", () => {
    expect(decode(text("seen_intro"))).toBe("seen_intro");
  });

  it("reads an enum array, with NULLs, as a list of strings", () => {
    const value = bytes(
      int32(1),
      int32(1),
      int32(UNKNOWN_ENUM),
      int32(3),
      int32(1),
      item(text("intro")),
      item(null),
      item(text("ranking")),
    );
    expect(decode(value)).toEqual(["intro", null, "ranking"]);
  });

  it("reads built-in elements with their codec and keeps dimensions", () => {
    const value = bytes(
      int32(2),
      int32(0),
      int32(INT4),
      int32(2),
      int32(1),
      int32(2),
      int32(1),
      item(int32(1)),
      item(int32(2)),
      item(int32(3)),
      item(int32(4)),
    );
    expect(decode(value)).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(decode(bytes(int32(0), int32(0), int32(UNKNOWN_ENUM)))).toEqual([]);
  });

  it("reads a composite as its fields and anything else as hex", () => {
    const record = bytes(
      int32(2),
      int32(INT4),
      item(int32(7)),
      int32(UNKNOWN_ENUM),
      item(text("gold")),
    );
    expect(decode(record)).toEqual([7, "gold"]);
    expect(decode(Uint8Array.from([0, 1, 255]))).toBe("\\x0001ff");
  });

  it("recognizes the driver's missing-codec error", () => {
    expect(
      isCodecFailure(
        'Cannot decode column "a" (type OID 1): no codec is registered for the type, so it is read as UTF-8 text',
      ),
    ).toBe(true);
    expect(isCodecFailure("relation does not exist")).toBe(false);
  });

  it("explains double quotes when they hid a text value", () => {
    const message = 'column "ana@x.com" does not exist';
    expect(queryHint(message, `select * from users where email = "ana@x.com"`)).toBe(
      `${message}. Double quotes name a column; write text in single quotes: 'ana@x.com'.`,
    );
    expect(queryHint('column "nme" does not exist', "select nme from users")).toBe(
      'column "nme" does not exist',
    );
  });
});
