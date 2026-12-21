// The wire format of `crates/crosstive-runtime/src/wire.rs`, for the web glue.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Both sides come from one spec, so this means a build mixed two versions of a module. */
export function malformed(): never {
  throw new Error('crosstive: malformed wire data');
}

/** Appends values to a growing buffer. */
export class Writer {
  private buffer = new Uint8Array(64);
  private view = new DataView(this.buffer.buffer);
  private size = 0;

  bytes(): Uint8Array {
    return this.buffer.subarray(0, this.size);
  }

  /** Grows the buffer for `count` more bytes; read `buffer` and `view` after it. */
  private reserve(count: number): number {
    const at = this.size;
    if (at + count > this.buffer.length) {
      const grown = new Uint8Array(Math.max(at + count, this.buffer.length * 2));
      grown.set(this.buffer.subarray(0, at));
      this.buffer = grown;
      this.view = new DataView(grown.buffer);
    }
    this.size += count;
    return at;
  }

  u8(value: number): void {
    const at = this.reserve(1);
    this.view.setUint8(at, value);
  }
  i8(value: number): void {
    const at = this.reserve(1);
    this.view.setInt8(at, value);
  }
  u16(value: number): void {
    const at = this.reserve(2);
    this.view.setUint16(at, value, true);
  }
  i16(value: number): void {
    const at = this.reserve(2);
    this.view.setInt16(at, value, true);
  }
  u32(value: number): void {
    const at = this.reserve(4);
    this.view.setUint32(at, value, true);
  }
  i32(value: number): void {
    const at = this.reserve(4);
    this.view.setInt32(at, value, true);
  }
  u64(value: bigint): void {
    const at = this.reserve(8);
    this.view.setBigUint64(at, value, true);
  }
  i64(value: bigint): void {
    const at = this.reserve(8);
    this.view.setBigInt64(at, value, true);
  }
  f32(value: number): void {
    const at = this.reserve(4);
    this.view.setFloat32(at, value, true);
  }
  f64(value: number): void {
    const at = this.reserve(8);
    this.view.setFloat64(at, value, true);
  }
  /** Keeps the place of a `u32` count that `setU32` fills in once it is known. */
  reserveU32(): number {
    return this.reserve(4);
  }
  setU32(at: number, value: number): void {
    this.view.setUint32(at, value, true);
  }
  /** A `u32` length, then the bytes. */
  raw(bytes: Uint8Array): void {
    this.u32(bytes.length);
    const at = this.reserve(bytes.length);
    this.buffer.set(bytes, at);
  }
  string(value: string): void {
    this.raw(encoder.encode(value));
  }
}

/** Reads values in the order they were written. */
export class Reader {
  private readonly view: DataView;
  private at = 0;

  constructor(private readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  private advance(count: number): number {
    if (count > this.data.length - this.at) {
      malformed();
    }
    const at = this.at;
    this.at += count;
    return at;
  }

  u8(): number {
    return this.view.getUint8(this.advance(1));
  }
  i8(): number {
    return this.view.getInt8(this.advance(1));
  }
  u16(): number {
    return this.view.getUint16(this.advance(2), true);
  }
  i16(): number {
    return this.view.getInt16(this.advance(2), true);
  }
  u32(): number {
    return this.view.getUint32(this.advance(4), true);
  }
  i32(): number {
    return this.view.getInt32(this.advance(4), true);
  }
  u64(): bigint {
    return this.view.getBigUint64(this.advance(8), true);
  }
  i64(): bigint {
    return this.view.getBigInt64(this.advance(8), true);
  }
  f32(): number {
    return this.view.getFloat32(this.advance(4), true);
  }
  f64(): number {
    return this.view.getFloat64(this.advance(8), true);
  }
  /** A count is checked against the bytes left before anything is allocated. */
  count(): number {
    const value = this.u32();
    if (value > this.data.length - this.at) {
      malformed();
    }
    return value;
  }
  raw(): Uint8Array {
    const size = this.u32();
    const at = this.advance(size);
    return this.data.subarray(at, at + size);
  }
  string(): string {
    return decoder.decode(this.raw());
  }
}
