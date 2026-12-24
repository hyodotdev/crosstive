// The files that `importFile` reads and `exportFile` writes. The FileSystem
// module holds the ones the browser keeps for the app, so an app that names a
// `file://` URI has it.

import {requireModule} from 'crosstive';

/** What this module uses of `@crosstive/file-system`. */
interface FileSystem {
  info(uri: string): Promise<{isDirectory: boolean; size: number} | null>;
  readBytes(uri: string): Promise<ArrayBuffer>;
  writeBytes(uri: string, bytes: Uint8Array): Promise<void>;
}

const fileSystem = () => requireModule<FileSystem>('FileSystem');

function requireFileUri(uri: string): void {
  if (!uri.startsWith('file://')) {
    throw new Error(`${uri} is not a file:// URI.`);
  }
}

/** Reads a SQLite file at a `file://` URI, or a `blob:` one, as pickers return. */
export async function readDatabase(uri: string): Promise<Uint8Array> {
  if (uri.startsWith('blob:')) {
    return new Uint8Array(await (await fetch(uri)).arrayBuffer());
  }
  requireFileUri(uri);
  if ((await fileSystem().info(uri))?.isDirectory !== false) {
    throw new Error(`There is no file ${uri}.`);
  }
  for (const log of [`${uri}-journal`, `${uri}-wal`]) {
    if ((await fileSystem().info(log))?.size) {
      throw new Error(`${log} holds changes that only iOS and Android can read.`);
    }
  }
  return new Uint8Array(await fileSystem().readBytes(uri));
}

/** Throws unless a file can be written to `uri`. */
export async function requireWritable(uri: string): Promise<void> {
  requireFileUri(uri);
  const directory = uri.slice(0, uri.lastIndexOf('/') + 1);
  if ((await fileSystem().info(directory))?.isDirectory !== true) {
    throw new Error(`There is no directory ${directory}.`);
  }
  if ((await fileSystem().info(uri))?.isDirectory === true) {
    throw new Error(`${uri} is a directory.`);
  }
}

export const writeFile = (uri: string, bytes: Uint8Array): Promise<void> =>
  fileSystem().writeBytes(uri, bytes);
