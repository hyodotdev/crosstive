/** A JSON value as a suite file holds it. */
export type Json =
  null | boolean | number | string | Json[] | { [key: string]: Json };

type JsonObject = { [key: string]: Json };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fromHex(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes.buffer;
}

interface ViewClass {
  new (buffer: ArrayBuffer, offset: number, length: number): ArrayBufferView;
  BYTES_PER_ELEMENT?: number;
}

const VIEWS: Record<string, ViewClass> = {
  Uint8Array,
  Uint16Array,
  Float32Array,
  DataView,
};

/** A view of `bytes` inside a larger buffer, so a module must respect its offset. */
function viewOf(bytes: ArrayBuffer, type: string): ArrayBufferView {
  const View = VIEWS[type];
  if (View === undefined) {
    throw new Error(`no view type ${type}`);
  }
  const offset = 8;
  const buffer = new Uint8Array(bytes.byteLength + 2 * offset);
  buffer.set(new Uint8Array(bytes), offset);
  const length = bytes.byteLength / (View.BYTES_PER_ELEMENT ?? 1);
  return new View(buffer.buffer, offset, length);
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Results that earlier steps of a case saved, by name. */
export type Saved = ReadonlyMap<string, unknown>;

/** Reads `name.field` of what a step saved. */
function read(text: string, saved: Saved): unknown {
  const [name, ...path] = text.split(".");
  if (!saved.has(name)) {
    throw new Error(`no step saved ${name}`);
  }
  return path.reduce<unknown>(
    (result, field) => (result as Record<string, unknown>)[field],
    saved.get(name),
  );
}

/** Puts what earlier steps saved into a pattern, for each `{"$saved": "name.field"}`. */
export function fill(pattern: Json, saved: Saved): Json {
  if (Array.isArray(pattern)) {
    return pattern.map((element) => fill(element, saved));
  }
  if (!isObject(pattern)) {
    return pattern;
  }
  if (typeof pattern.$saved === "string") {
    return read(pattern.$saved, saved) as Json;
  }
  return Object.fromEntries(
    Object.entries(pattern).map(([key, field]) => [key, fill(field, saved)]),
  );
}

/**
 * Turns an argument from a suite file into the value the module takes.
 * `{"$saved": "name.field"}` reads a result an earlier step saved, and
 * `{"$bytes": "ab01", "as": "Uint8Array"}` passes the bytes as that view.
 */
export function decode(value: Json, saved: Saved = new Map()): unknown {
  if (Array.isArray(value)) {
    return value.map((element) => decode(element, saved));
  }
  if (!isObject(value)) {
    return value;
  }
  if (typeof value.$saved === "string") {
    return read(value.$saved, saved);
  }
  if (typeof value.$bytes === "string") {
    const bytes = fromHex(value.$bytes);
    return typeof value.as === "string" ? viewOf(bytes, value.as) : bytes;
  }
  if (typeof value.$bigint === "string") {
    return BigInt(value.$bigint);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [key, decode(field, saved)]),
  );
}

/** Spells a value a module returned, for a failure message. */
export function describe(value: unknown): string {
  if (typeof value === "bigint") {
    return `${value}n`;
  }
  if (value instanceof ArrayBuffer) {
    return `bytes(${toHex(value)})`;
  }
  if (Array.isArray(value)) {
    return `[${value.map(describe).join(", ")}]`;
  }
  if (isObject(value)) {
    const fields = Object.entries(value).map(
      ([key, field]) => `${key}: ${describe(field)}`,
    );
    return `{${fields.join(", ")}}`;
  }
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

const TYPES: Record<string, (value: unknown) => boolean> = {
  string: (value) => typeof value === "string",
  number: (value) => typeof value === "number",
  boolean: (value) => typeof value === "boolean",
  bigint: (value) => typeof value === "bigint",
  bytes: (value) => value instanceof ArrayBuffer,
};

function matchesType(pattern: JsonObject, actual: unknown): boolean {
  if (!TYPES[String(pattern.$type)]?.(actual)) {
    return false;
  }
  return (
    pattern.length === undefined ||
    (actual as ArrayBuffer).byteLength === pattern.length
  );
}

/** Whether every pattern matches a different element of `actual`. */
function matchesUnordered(patterns: Json[], actual: unknown): boolean {
  if (!Array.isArray(actual) || actual.length !== patterns.length) {
    return false;
  }
  const left = [...actual];
  return patterns.every((pattern) => {
    const index = left.findIndex((element) => matches(pattern, element));
    if (index < 0) {
      return false;
    }
    left.splice(index, 1);
    return true;
  });
}

/** Whether an array has an element for every pattern, an object every field, or a string the text. */
function matchesContains(pattern: Json, actual: unknown): boolean {
  if (Array.isArray(pattern)) {
    return (
      Array.isArray(actual) &&
      pattern.every((element) =>
        actual.some((value) => matches(element, value)),
      )
    );
  }
  if (typeof pattern === "string") {
    return typeof actual === "string" && actual.includes(pattern);
  }
  return (
    isObject(pattern) &&
    isObject(actual) &&
    Object.keys(pattern).every((key) => matches(pattern[key], actual[key]))
  );
}

/**
 * Whether `actual`, a value a module returned, is what `pattern` describes.
 *
 * A pattern is a JSON value that must be equal, or an object with one of
 * these keys: `$bytes` (an `ArrayBuffer` with these bytes in hex), `$bigint`
 * (a `bigint` in decimal), `$type` (any value of that type; `length` narrows
 * `bytes`), `$unordered` (an array in any order), `$contains` (an array, an
 * object, or a string that may hold more), `$oneOf` (any of several patterns).
 */
export function matches(pattern: Json, actual: unknown): boolean {
  if (Array.isArray(pattern)) {
    return (
      Array.isArray(actual) &&
      actual.length === pattern.length &&
      pattern.every((element, index) => matches(element, actual[index]))
    );
  }
  if (!isObject(pattern)) {
    return actual === pattern;
  }
  if (typeof pattern.$bytes === "string") {
    return actual instanceof ArrayBuffer && toHex(actual) === pattern.$bytes;
  }
  if (typeof pattern.$bigint === "string") {
    return typeof actual === "bigint" && String(actual) === pattern.$bigint;
  }
  if (pattern.$type !== undefined) {
    return matchesType(pattern, actual);
  }
  if (Array.isArray(pattern.$unordered)) {
    return matchesUnordered(pattern.$unordered, actual);
  }
  if (pattern.$contains !== undefined) {
    return matchesContains(pattern.$contains, actual);
  }
  if (Array.isArray(pattern.$oneOf)) {
    return pattern.$oneOf.some((option) => matches(option, actual));
  }
  const keys = Object.keys(pattern);
  return (
    isObject(actual) &&
    !(actual instanceof ArrayBuffer) &&
    Object.keys(actual).length === keys.length &&
    keys.every((key) => matches(pattern[key], actual[key]))
  );
}
