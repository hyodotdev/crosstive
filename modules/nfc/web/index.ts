// The Nfc module on the web: Web NFC, which Chrome on Android has.

import { moduleError } from "crosstive/src/web";

import type {
  NewRecord,
  NfcOptions,
  NfcRecord,
  NfcState,
  NfcTag,
  WriteOptions,
} from "../src";

/** The parts of Web NFC that the module uses. TypeScript's own library has none. */
interface Reader extends EventTarget {
  scan(options: { signal: AbortSignal }): Promise<void>;
  write(
    message: { records: Content[] },
    options: { signal: AbortSignal },
  ): Promise<void>;
  makeReadOnly?(options: { signal: AbortSignal }): Promise<void>;
}
interface Content {
  recordType: string;
  mediaType?: string;
  lang?: string;
  data?: BufferSource | string;
}
interface Found {
  recordType: string;
  mediaType?: string;
  lang?: string;
  encoding?: string;
  data?: DataView;
  /** The records inside this one, as in a smart poster. */
  toRecords?(): Found[] | null;
}
interface Reading extends Event {
  serialNumber: string;
  message: { records: Found[] };
}

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError("Nfc", "NfcError", code, fields);

const { NDEFReader } = globalThis as { NDEFReader?: new () => Reader };

export async function state(): Promise<NfcState> {
  return NDEFReader === undefined ? "unavailable" : "on";
}

let current: AbortController | null = null;

/** Does the work of one call. `null` when `close` ended it. */
async function use<T>(
  work: (reader: Reader, signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  if (NDEFReader === undefined) {
    throw error("unavailable");
  }
  if (current !== null) {
    throw error("busy");
  }
  const controller = new AbortController();
  current = controller;
  try {
    return await work(new NDEFReader(), controller.signal);
  } catch (thrown) {
    if (controller.signal.aborted) {
      return null;
    }
    throw failure(thrown);
  } finally {
    controller.abort();
    // After `close`, the next call may have begun.
    if (current === controller) {
      current = null;
    }
  }
}

function failure(thrown: unknown): unknown {
  if (!(thrown instanceof DOMException)) {
    return thrown instanceof TypeError
      ? error("invalid-input", { message: thrown.message })
      : thrown;
  }
  switch (thrown.name) {
    case "NotAllowedError":
      return error("permission-denied");
    case "NotSupportedError":
      return error("unavailable");
    case "NotReadableError":
      return error("off");
    case "NetworkError":
      return error("tag-lost");
    case "SyntaxError":
      return error("invalid-input", { message: thrown.message });
    default:
      return error("failed", { message: thrown.message });
  }
}

export const read = (_options?: NfcOptions | null): Promise<NfcTag | null> =>
  use(waitForTag);

function waitForTag(reader: Reader, signal: AbortSignal): Promise<NfcTag> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () =>
      reject(new DOMException("", "AbortError")),
    );
    reader.addEventListener("reading", (event) =>
      resolve(tagOf(event as Reading)),
    );
    reader.addEventListener("readingerror", () =>
      reject(error("failed", { message: "The browser cannot read this tag." })),
    );
    reader.scan({ signal }).catch(reject);
  });
}

function tagOf({ serialNumber, message }: Reading): NfcTag {
  return {
    id: serialNumber.replaceAll(":", "") || null,
    // The browser tells neither.
    technologies: [],
    writable: true,
    capacity: null,
    records: message.records.map(recordOf),
  };
}

function recordOf(found: Found): NfcRecord {
  const { recordType, mediaType, lang, encoding, data } = found;
  const bytes = data
    ? (data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      ) as ArrayBuffer)
    : new ArrayBuffer(0);
  const isText = recordType === "text";
  const url = linkOf(found);
  return {
    text: isText ? new TextDecoder(encoding ?? "utf-8").decode(bytes) : null,
    url,
    language: isText ? (lang ?? null) : null,
    kind:
      url !== null
        ? "url"
        : recordType === "empty"
          ? ""
          : (mediaType ?? recordType),
    data: bytes,
  };
}

/** The link of a link record, of an absolute URL, or in a smart poster. */
function linkOf(found: Found): string | null {
  switch (found.recordType) {
    case "url":
    case "absolute-url":
      return new TextDecoder().decode(found.data);
    case "smart-poster":
      return (
        found
          .toRecords?.()
          ?.map(linkOf)
          .find((link) => link !== null) ?? null
      );
    default:
      return null;
  }
}

export async function write(
  records: readonly NewRecord[],
  options?: WriteOptions | null,
): Promise<NfcTag | null> {
  if (records.length === 0) {
    throw error("invalid-input", { message: "There is no record to write." });
  }
  const message = { records: records.map(contentOf) };
  return use(async (reader, signal) => {
    await reader.write(message, { signal });
    if (options?.locks) {
      if (reader.makeReadOnly === undefined) {
        throw error("unavailable");
      }
      await reader.makeReadOnly({ signal });
    }
    return {
      id: null,
      technologies: [],
      records: [],
      writable: true,
      capacity: null,
    };
  });
}

function contentOf({ text, language, url, kind, data }: NewRecord): Content {
  if (text != null) {
    return { recordType: "text", lang: language ?? "en", data: text };
  }
  if (url != null) {
    return { recordType: "url", data: url };
  }
  if (kind == null) {
    throw error("invalid-input", {
      message: "A record needs a text, a url, or a kind.",
    });
  }
  const content = data ?? new ArrayBuffer(0);
  return kind.includes("/")
    ? { recordType: "mime", mediaType: kind, data: content }
    : { recordType: kind, data: content };
}

export async function close(): Promise<void> {
  current?.abort();
  current = null;
}
