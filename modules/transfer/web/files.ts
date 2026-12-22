// The files a transfer reads and writes. The FileSystem module holds the ones
// the browser keeps for the app, so an app that names a `file://` URI has it.

import {requireModule} from 'crosstive';

/** What this module uses of `@crosstive/file-system`. */
interface FileSystem {
  info(uri: string): Promise<{isDirectory: boolean} | null>;
  readBytes(uri: string): Promise<ArrayBuffer>;
  writeBytes(uri: string, bytes: Uint8Array): Promise<void>;
}

export interface FileToSend {
  content: Blob;
  name: string;
  type: string;
}

/** Types of the files apps upload most; a browser has no list to ask. */
const TYPES: Record<string, string> = {
  aac: 'audio/aac',
  avif: 'image/avif',
  csv: 'text/csv',
  gif: 'image/gif',
  heic: 'image/heic',
  html: 'text/html',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  m4a: 'audio/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  wav: 'audio/wav',
  webm: 'video/webm',
  webp: 'image/webp',
  zip: 'application/zip',
};

const fileSystem = () => requireModule<FileSystem>('FileSystem');

/** Throws unless a file can be written to `uri`. */
export async function requireWritable(uri: string): Promise<void> {
  if (!uri.startsWith('file://')) {
    throw new Error(`${uri} is not a file:// URI.`);
  }
  const directory = uri.slice(0, uri.lastIndexOf('/') + 1);
  if ((await fileSystem().info(directory))?.isDirectory !== true) {
    throw new Error(`There is no directory ${directory}.`);
  }
  if (uri === directory || (await fileSystem().info(uri))?.isDirectory === true) {
    throw new Error(`${uri} is a directory.`);
  }
}

export const writeFile = (uri: string, bytes: Uint8Array): Promise<void> =>
  fileSystem().writeBytes(uri, bytes);

/** Reads a `file://` URI, or a `blob:` or `data:` one, as pickers return. */
export async function readFile(uri: string): Promise<FileToSend> {
  if (uri.startsWith('file://')) {
    const name = decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const content = new Blob([await fileSystem().readBytes(uri)]);
    return {content, name, type: TYPES[extension] ?? 'application/octet-stream'};
  }
  if (!/^(blob|data):/.test(uri)) {
    throw new Error(`${uri} is not a file.`);
  }
  const content = await (await fetch(uri)).blob();
  return {content, name: 'file', type: content.type || 'application/octet-stream'};
}
