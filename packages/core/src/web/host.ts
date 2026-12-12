// One Rust module's WebAssembly instance, and how a call crosses its C ABI.

import {bytesArgument, internalError, noError, type Codec, type ErrorCodec, type Scalar} from './codecs';
import {CACHE_DIR, DATA_DIR, type Files} from './files';
import {wasi} from './wasi';
import {Reader, Writer} from './wire';

const OK = 0;
const MODULE_ERROR = 1;
const ENOSYS = 52;

type Export = (...args: (number | bigint)[]) => number | bigint | undefined;
type Settle = (status: number, data: Uint8Array) => void;
type Listener = (data: Uint8Array) => void;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Reads a C scalar the module wrote through an out pointer. */
function readScalar(view: DataView, at: number, scalar: Scalar): unknown {
  switch (scalar) {
    case 'bool':
      return view.getUint8(at) !== 0;
    case 'i8':
      return view.getInt8(at);
    case 'u8':
      return view.getUint8(at);
    case 'i16':
      return view.getInt16(at, true);
    case 'u16':
      return view.getUint16(at, true);
    case 'i32':
      return view.getInt32(at, true);
    case 'u32':
      return view.getUint32(at, true);
    case 'i64':
      return view.getBigInt64(at, true);
    case 'u64':
      return view.getBigUint64(at, true);
    case 'f32':
      return view.getFloat32(at, true);
    case 'f64':
      return view.getFloat64(at, true);
  }
}

/** WebAssembly takes a `bool` as an `i32` and a `u64` as a signed `i64`. */
function scalarArgument(scalar: Scalar, value: number | bigint | boolean): number | bigint {
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  return scalar === 'u64' ? BigInt.asIntN(64, value as bigint) : value;
}

export class WasmModule {
  private exports!: Record<string, Export>;
  private memory!: WebAssembly.Memory;
  /** Out pointers: data, length, error, error length, then an 8-byte scalar. */
  private slots = 0;
  private done = 0;
  private emit = 0;
  private stopped: string | null = null;
  private nextContext = 1;
  private readonly pending = new Map<number, Settle>();
  private readonly listeners = new Map<number, Listener>();

  private constructor(
    readonly name: string,
    private readonly prefix: string,
  ) {}

  /** Instantiates the module and gives it its directories. */
  static async load(name: string, prefix: string, url: string, files: Files): Promise<WasmModule> {
    const host = new WasmModule(name, prefix);
    const compiled = await WebAssembly.compile(await (await fetch(url)).arrayBuffer());
    const imports = WebAssembly.Module.imports(compiled);
    const system: Record<string, unknown> = wasi(files, () => host.memory);
    for (const item of imports) {
      if (item.module === 'wasi_snapshot_preview1' && !(item.name in system)) {
        system[item.name] = () => ENOSYS;
      }
    }
    const instance = await WebAssembly.instantiate(compiled, {
      wasi_snapshot_preview1: system as WebAssembly.ModuleImports,
      crosstive: {
        // Copy and free now; app code runs later, never inside the module.
        done: (context: number, status: number, ptr: number, len: number) => {
          const data = host.take(ptr, len);
          const settle = host.pending.get(context);
          host.pending.delete(context);
          if (settle !== undefined) {
            queueMicrotask(() => settle(status, data));
          }
        },
        emit: (context: number, ptr: number, len: number) => {
          const data = host.take(ptr, len);
          const listener = host.listeners.get(context);
          if (listener !== undefined) {
            queueMicrotask(() => listener(data));
          }
        },
      },
    });
    host.exports = instance.exports as unknown as Record<string, Export>;
    host.memory = instance.exports.memory as WebAssembly.Memory;
    host.exports._initialize();
    host.slots = host.raw('alloc', 32) as number;
    host.done = host.raw('web_done') as number;
    host.emit = host.raw('web_emit') as number;
    const data = host.put(encoder.encode(DATA_DIR));
    const cache = host.put(encoder.encode(CACHE_DIR));
    host.raw('init', ...data, ...cache);
    host.free(...data);
    host.free(...cache);
    return host;
  }

  /** Calls an export. Anything thrown inside the module stops it for good. */
  private raw(member: string, ...args: (number | bigint)[]): number | bigint | undefined {
    if (this.stopped !== null) {
      throw internalError(this.name, this.stopped);
    }
    try {
      return this.exports[`${this.prefix}_${member}`](...args);
    } catch (error) {
      this.stopped = `${this.name} stopped after a failure inside the module: ${String(error)}`;
      throw internalError(this.name, this.stopped);
    }
  }

  private view(): DataView {
    return new DataView(this.memory.buffer);
  }

  private put(bytes: Uint8Array): [number, number] {
    const ptr = this.raw('alloc', bytes.length) as number;
    new Uint8Array(this.memory.buffer).set(bytes, ptr);
    return [ptr, bytes.length];
  }

  private free(ptr: number, len: number): void {
    if (ptr !== 0 && this.stopped === null) {
      this.raw('free', ptr, len);
    }
  }

  private take(ptr: number, len: number): Uint8Array {
    const data = new Uint8Array(this.memory.buffer).slice(ptr, ptr + len);
    this.free(ptr, len);
    return data;
  }

  /** The 8-byte-aligned scalar slot. */
  private scalarSlot(): number {
    return (this.slots + 16 + 7) & ~7;
  }

  /** Converts arguments, runs `body` with the C arguments, then frees them. */
  private withArguments<T>(
    params: readonly (readonly [string, Codec])[],
    args: readonly unknown[],
    body: (c: (number | bigint)[]) => T,
  ): T {
    const c: (number | bigint)[] = [];
    const owned: [number, number][] = [];
    try {
      params.forEach(([name, codec], index) => {
        const value = args[index];
        if (codec.pass === 'scalar') {
          c.push(scalarArgument(codec.scalar!, codec.fromJs(value, name) as number));
          return;
        }
        let bytes: Uint8Array;
        if (codec.pass === 'wire') {
          const w = new Writer();
          codec.write(w, value, name);
          bytes = w.bytes();
        } else if (codec.pass === 'bytes') {
          bytes = bytesArgument(value, name);
        } else {
          bytes = codec.fromJs(value, name) as Uint8Array;
        }
        const slice = this.put(bytes);
        owned.push(slice);
        c.push(...slice);
      });
      return body(c);
    } finally {
      for (const slice of owned) {
        this.free(...slice);
      }
    }
  }

  /** Reads what a non-zero status left in the error slots, as the error to throw. */
  private failure(status: number, data: Uint8Array, error: ErrorCodec | null): Error {
    return status === MODULE_ERROR
      ? (error ?? noError).raise(this.name, new Reader(data))
      : internalError(this.name, decoder.decode(data));
  }

  sync(
    member: string,
    params: readonly (readonly [string, Codec])[],
    returns: Codec,
    error: ErrorCodec | null,
    args: readonly unknown[],
  ): unknown {
    return this.withArguments(params, args, (c) => {
      const s = this.slots;
      const out =
        returns.pass === 'nothing' ? [] : returns.pass === 'scalar' ? [this.scalarSlot()] : [s, s + 4];
      const status = this.raw(member, ...c, ...out, s + 8, s + 12) as number;
      const view = this.view();
      if (status !== OK) {
        throw this.failure(status, this.take(view.getUint32(s + 8, true), view.getUint32(s + 12, true)), error);
      }
      switch (returns.pass) {
        case 'nothing':
          return undefined;
        case 'scalar':
          return readScalar(view, this.scalarSlot(), returns.scalar!);
        case 'text':
          return decoder.decode(this.take(view.getUint32(s, true), view.getUint32(s + 4, true)));
        case 'bytes':
          return this.take(view.getUint32(s, true), view.getUint32(s + 4, true)).buffer;
        case 'wire':
          return returns.read(new Reader(this.take(view.getUint32(s, true), view.getUint32(s + 4, true))));
      }
    });
  }

  async(
    member: string,
    params: readonly (readonly [string, Codec])[],
    returns: Codec,
    error: ErrorCodec | null,
    args: readonly unknown[],
  ): Promise<unknown> {
    const context = this.nextContext++;
    let fail!: (error: unknown) => void;
    const result = new Promise((resolve, reject) => {
      fail = reject;
      this.pending.set(context, (status, data) => {
        if (status === OK) {
          resolve(returns.read(new Reader(data)));
        } else {
          reject(this.failure(status, data, error));
        }
      });
    });
    // A bad argument throws, as the C++ glue does; a failure inside the
    // module rejects the promise.
    try {
      this.withArguments(params, args, (c) => {
        try {
          this.raw(member, ...c, context, this.done);
        } catch (thrown) {
          this.pending.delete(context);
          fail(thrown);
        }
      });
    } catch (thrown) {
      this.pending.delete(context);
      throw thrown;
    }
    return result;
  }

  /** Starts an event's source; `listener` gets each value's bytes. */
  subscribe(member: string, listener: Listener): number {
    const context = this.nextContext++;
    this.listeners.set(context, listener);
    const s = this.slots;
    const status = this.raw(`${member}_subscribe`, context, this.emit, s + 8, s + 12) as number;
    if (status !== OK) {
      this.listeners.delete(context);
      const view = this.view();
      throw this.failure(status, this.take(view.getUint32(s + 8, true), view.getUint32(s + 12, true)), null);
    }
    return context;
  }

  unsubscribe(member: string, context: number): void {
    this.listeners.delete(context);
    this.raw(`${member}_unsubscribe`, context);
  }
}
