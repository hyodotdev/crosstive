// Converts one spec type between JavaScript and the C ABI or the wire format,
// with the same checks and messages as `cpp/crosstive/Runtime.h`.

import '../errors';
import {malformed, type Reader, type Writer} from './wire';

/** How a value crosses the C ABI: see `crates/crosstive-codegen/src/abi.rs`. */
export type Pass = 'nothing' | 'scalar' | 'text' | 'bytes' | 'wire';

/** A C scalar type and how the glue reads it from an out pointer. */
export type Scalar =
  | 'bool'
  | 'i8'
  | 'i16'
  | 'i32'
  | 'i64'
  | 'u8'
  | 'u16'
  | 'u32'
  | 'u64'
  | 'f32'
  | 'f64';

export interface Codec {
  readonly pass: Pass;
  readonly scalar?: Scalar;
  /** Checks a value and returns what the C ABI takes: a number, a bigint, or bytes. */
  fromJs(value: unknown, what: string): number | bigint | boolean | Uint8Array;
  write(w: Writer, value: unknown, what: string): void;
  read(r: Reader): unknown;
  /** What the argument `name` stands for when it is left out at the end; `undefined` when it is required. */
  leftOut?(name: string): unknown;
}

const encoder = new TextEncoder();

/** Throws `TypeError: Expected a string for `key`.` */
export function typeError(expected: string, what: string): never {
  throw new TypeError(`Expected ${expected} for \`${what}\`.`);
}

/** Builds the error a module throws, as an instance of its class. */
export function moduleError(
  module: string,
  errorName: string,
  code: string,
  fields: Record<string, unknown> = {},
): Error {
  return globalThis.__crosstiveError(errorName, {...fields, module, code});
}

export function internalError(module: string, message: string): Error {
  return moduleError(module, 'CrosstiveError', 'internal', {message});
}

export function unavailableError(module: string, member: string): Error {
  return moduleError(module, 'CrosstiveError', 'unavailable', {
    message: `${module}.${member} is not available on this platform.`,
  });
}

function notWire(): never {
  throw new Error('crosstive: this value does not cross as an argument');
}

export const unit: Codec = {
  pass: 'nothing',
  fromJs: notWire,
  write: () => {},
  read: () => undefined,
};

export const bool: Codec = {
  pass: 'scalar',
  scalar: 'bool',
  fromJs(value, what) {
    if (typeof value !== 'boolean') {
      typeError('a boolean', what);
    }
    return value;
  },
  write(w, value, what) {
    w.u8(this.fromJs(value, what) ? 1 : 0);
  },
  read: (r) => r.u8() !== 0,
};

type IntScalar = 'i8' | 'i16' | 'i32' | 'u8' | 'u16' | 'u32';

/** Integers up to 32 bits are numbers; a fraction or an out-of-range value is a TypeError. */
function int(scalar: IntScalar, min: number, max: number): Codec {
  return {
    pass: 'scalar',
    scalar,
    fromJs(value, what) {
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < min ||
        value > max
      ) {
        typeError(`an integer from ${min} to ${max}`, what);
      }
      return value;
    },
    write(w, value, what) {
      w[scalar](this.fromJs(value, what) as number);
    },
    read: (r) => r[scalar](),
  };
}

export const i8 = int('i8', -128, 127);
export const i16 = int('i16', -32768, 32767);
export const i32 = int('i32', -2147483648, 2147483647);
export const u8 = int('u8', 0, 255);
export const u16 = int('u16', 0, 65535);
export const u32 = int('u32', 0, 4294967295);

/** 64-bit integers are bigints, so no value loses precision. */
export const i64: Codec = {
  pass: 'scalar',
  scalar: 'i64',
  fromJs(value, what) {
    if (typeof value !== 'bigint' || BigInt.asIntN(64, value) !== value) {
      typeError('a bigint that fits in 64 signed bits', what);
    }
    return value;
  },
  write(w, value, what) {
    w.i64(this.fromJs(value, what) as bigint);
  },
  read: (r) => r.i64(),
};

export const u64: Codec = {
  pass: 'scalar',
  scalar: 'u64',
  fromJs(value, what) {
    if (typeof value !== 'bigint' || BigInt.asUintN(64, value) !== value) {
      typeError('a bigint from 0 that fits in 64 bits', what);
    }
    return value;
  },
  write(w, value, what) {
    w.u64(this.fromJs(value, what) as bigint);
  },
  read: (r) => r.u64(),
};

function float(scalar: 'f32' | 'f64'): Codec {
  return {
    pass: 'scalar',
    scalar,
    fromJs(value, what) {
      if (typeof value !== 'number') {
        typeError('a number', what);
      }
      return value;
    },
    write(w, value, what) {
      w[scalar](this.fromJs(value, what) as number);
    },
    read: (r) => r[scalar](),
  };
}

export const f32 = float('f32');
export const f64 = float('f64');

export const string: Codec = {
  pass: 'text',
  fromJs(value, what) {
    if (typeof value !== 'string') {
      typeError('a string', what);
    }
    return encoder.encode(value);
  },
  write(w, value, what) {
    w.raw(this.fromJs(value, what) as Uint8Array);
  },
  read: (r) => r.string(),
};

/** Bytes from an ArrayBuffer or a typed-array view; results are ArrayBuffers. */
export const bytes: Codec = {
  pass: 'bytes',
  fromJs(value, what) {
    if (value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    typeError('an ArrayBuffer or a typed array', what);
  },
  write(w, value, what) {
    w.raw(this.fromJs(value, what) as Uint8Array);
  },
  read: (r) => r.raw().slice().buffer,
};

/** A bytes parameter: bytes as `bytes` takes them, or a string's UTF-8 bytes. */
export function bytesArgument(value: unknown, what: string): Uint8Array {
  if (typeof value === 'string') {
    return encoder.encode(value);
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return bytes.fromJs(value, what) as Uint8Array;
  }
  typeError('an ArrayBuffer, a typed array, or a string', what);
}

function wire(
  write: (w: Writer, value: unknown, what: string) => void,
  read: (r: Reader) => unknown,
): Codec {
  return {pass: 'wire', fromJs: notWire, write, read};
}

/** `null` and `undefined` both mean "no value"; results use `null`. */
export function option(of: Codec): Codec {
  return {
    ...wire(
      (w, value, what) => {
        if (value === null || value === undefined) {
          w.u8(0);
        } else {
          w.u8(1);
          of.write(w, value, what);
        }
      },
      (r) => (r.u8() !== 0 ? of.read(r) : null),
    ),
    leftOut: () => null,
  };
}

export function list(of: Codec): Codec {
  return wire(
    (w, value, what) => {
      if (!Array.isArray(value)) {
        typeError('an array', what);
      }
      w.u32(value.length);
      for (const item of value) {
        of.write(w, item, what);
      }
    },
    (r) => {
      const size = r.count();
      const out: unknown[] = [];
      for (let i = 0; i < size; i++) {
        out.push(of.read(r));
      }
      return out;
    },
  );
}

/** A plain object with string keys. */
export function map(of: Codec): Codec {
  return wire(
    (w, value, what) => {
      const object = asObject(value, what);
      const keys = Object.keys(object);
      w.u32(keys.length);
      for (const key of keys) {
        w.string(key);
        of.write(w, object[key], what);
      }
    },
    (r) => {
      const size = r.count();
      const out: Record<string, unknown> = {};
      for (let i = 0; i < size; i++) {
        const key = r.string();
        out[key] = of.read(r);
      }
      return out;
    },
  );
}

/** Arrays and objects of a `Json` nest at most this deep: `Json::MAX_DEPTH`. */
const JSON_MAX_DEPTH = 128;

const JSON_NULL = 0;
const JSON_FALSE = 1;
const JSON_TRUE = 2;
const JSON_NUMBER = 3;
const JSON_STRING = 4;
const JSON_ARRAY = 5;
const JSON_OBJECT = 6;

function writeJson(w: Writer, value: unknown, what: string, depth: number): void {
  if (value === null) {
    w.u8(JSON_NULL);
  } else if (typeof value === 'boolean') {
    w.u8(value ? JSON_TRUE : JSON_FALSE);
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      typeError('a JSON value whose numbers are finite', what);
    }
    w.u8(JSON_NUMBER);
    w.f64(value);
  } else if (typeof value === 'string') {
    w.u8(JSON_STRING);
    w.string(value);
  } else if (typeof value === 'object' && !(value instanceof ArrayBuffer)) {
    if (depth === 0) {
      typeError(`a JSON value nested at most ${JSON_MAX_DEPTH} levels deep`, what);
    }
    if (Array.isArray(value)) {
      w.u8(JSON_ARRAY);
      w.u32(value.length);
      // By index, so a hole becomes `null` like any other `undefined`.
      for (let i = 0; i < value.length; i++) {
        const item: unknown = value[i];
        if (item === undefined) {
          w.u8(JSON_NULL);
        } else {
          writeJson(w, item, what, depth - 1);
        }
      }
      return;
    }
    w.u8(JSON_OBJECT);
    const countAt = w.reserveU32();
    let written = 0;
    // `for...in` gives the names JSI gives the C++ glue.
    for (const key in value) {
      const property = (value as Record<string, unknown>)[key];
      if (property === undefined) {
        continue;
      }
      w.string(key);
      writeJson(w, property, what, depth - 1);
      written++;
    }
    w.setU32(countAt, written);
  } else {
    // `undefined`, a function, a symbol, or a bigint.
    typeError('a JSON value', what);
  }
}

function readJson(r: Reader, depth: number): unknown {
  switch (r.u8()) {
    case JSON_NULL:
      return null;
    case JSON_FALSE:
      return false;
    case JSON_TRUE:
      return true;
    case JSON_NUMBER: {
      // JSON has no NaN or infinity; a module that sends one gets `null`.
      const value = r.f64();
      return Number.isFinite(value) ? value : null;
    }
    case JSON_STRING:
      return r.string();
    case JSON_ARRAY: {
      if (depth === 0) {
        malformed();
      }
      const size = r.count();
      const out: unknown[] = [];
      for (let i = 0; i < size; i++) {
        out.push(readJson(r, depth - 1));
      }
      return out;
    }
    case JSON_OBJECT: {
      if (depth === 0) {
        malformed();
      }
      const size = r.count();
      const out: Record<string, unknown> = {};
      for (let i = 0; i < size; i++) {
        const key = r.string();
        // Assigning `__proto__` would replace the prototype; this makes it a key.
        Object.defineProperty(out, key, {
          value: readJson(r, depth - 1),
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      return out;
    }
    default:
      return malformed();
  }
}

/**
 * `crosstive::Json`: null, a boolean, a finite number, a string, an array, or
 * an object of them. A property that holds `undefined` is left out and
 * `undefined` in an array becomes `null`, as `JSON.stringify` does.
 */
export const json: Codec = wire(
  (w, value, what) => writeJson(w, value, what, JSON_MAX_DEPTH),
  (r) => readJson(r, JSON_MAX_DEPTH),
);

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    typeError('an object', what);
  }
  return value as Record<string, unknown>;
}

/** Field name, then its codec. A thunk lets a type name one declared later. */
export type Fields = readonly (readonly [string, () => Codec])[];

function writeFields(w: Writer, object: Record<string, unknown>, fields: Fields): void {
  for (const [name, codec] of fields) {
    codec().write(w, object[name], name);
  }
}

function readFields(r: Reader, fields: Fields, into: Record<string, unknown>): Record<string, unknown> {
  for (const [name, codec] of fields) {
    into[name] = codec().read(r);
  }
  return into;
}

export function record(fields: Fields): Codec {
  return {
    ...wire(
      (w, value, what) => writeFields(w, asObject(value, what), fields),
      (r) => readFields(r, fields, {}),
    ),
    // The rule of `required_params` in `abi.rs`.
    leftOut: (name) =>
      name === 'options' && fields.every(([field, codec]) => codec().leftOut?.(field) === null) ? {} : undefined,
  };
}

/** `'a'`, `'a' or 'b'`, `'a', 'b', or 'c'`. */
function oneOf(tags: readonly string[]): string {
  const quoted = tags.map((tag) => `'${tag}'`);
  if (quoted.length <= 1) {
    return quoted.join('');
  }
  if (quoted.length === 2) {
    return `${quoted[0]} or ${quoted[1]}`;
  }
  return `${quoted.slice(0, -1).join(', ')}, or ${quoted[quoted.length - 1]}`;
}

/** A plain enum is a string in JavaScript and a variant index on the wire. */
export function plainEnum(tags: readonly string[]): Codec {
  return wire(
    (w, value, what) => {
      const index = typeof value === 'string' ? tags.indexOf(value) : -1;
      if (index < 0) {
        typeError(oneOf(tags), what);
      }
      w.u32(index);
    },
    (r) => tags[r.u32()] ?? malformed(),
  );
}

/** Variant tag in kebab-case, then its fields. */
export type Variants = readonly (readonly [string, Fields])[];

/** An enum with data is an object whose `type` names the variant. */
export function dataEnum(variants: Variants): Codec {
  const tags = variants.map(([tag]) => tag);
  return wire(
    (w, value, what) => {
      const object = asObject(value, what);
      const index = tags.indexOf(object.type as string);
      if (index < 0) {
        typeError(`an object whose \`type\` is ${oneOf(tags)}`, what);
      }
      w.u32(index);
      writeFields(w, object, variants[index][1]);
    },
    (r) => {
      const variant = variants[r.u32()] ?? malformed();
      return readFields(r, variant[1], {type: variant[0]});
    },
  );
}

/** Reads a member's own error and returns it as an instance of its class. */
export interface ErrorCodec {
  raise(module: string, r: Reader): Error;
}

export function error(name: string, variants: Variants): ErrorCodec {
  return {
    raise(module, r) {
      const variant = variants[r.u32()] ?? malformed();
      return moduleError(module, name, variant[0], readFields(r, variant[1], {}));
    },
  };
}

/** For members that declare no error. */
export const noError: ErrorCodec = {
  raise: (module) =>
    internalError(module, 'an error arrived from a member that declares none'),
};
