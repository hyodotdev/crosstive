// Loads pdf.js with the first file.

import {assetText, runScript, scriptUrl} from 'crosstive/src/web';

import type {DataFile, PdfDocument, PdfJs} from './types';

let loading: Promise<PdfJs> | null = null;

/** pdf.js, loaded once. A load that failed starts again with the next file. */
export function loadPdfJs(): Promise<PdfJs> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<PdfJs> {
  const [worker] = await Promise.all([
    scriptUrl(require('../pdfjs-worker.txt')),
    runScript(require('../pdfjs.txt')),
  ]);
  const {crosstivePdfJs: library} = globalThis as unknown as {crosstivePdfJs: PdfJs};
  library.GlobalWorkerOptions.workerSrc = worker;
  return library;
}

export interface OpenFile {
  readonly document: PdfDocument;
  close(): void;
}

/** Opens a file, or throws what pdf.js throws. */
export async function openFile(library: PdfJs, uri: string, password: string | null | undefined): Promise<OpenFile> {
  const task = library.getDocument({
    url: uri,
    password: password ?? undefined,
    // Names only: `Data` finds the files.
    cMapUrl: 'cmaps/',
    standardFontDataUrl: 'fonts/',
    wasmUrl: 'wasm/',
    BinaryDataFactory: Data,
    verbosity: 0,
  });
  const close = () => void task.destroy();
  try {
    return {document: await task.promise, close};
  } catch (error) {
    close();
    throw error;
  }
}

type Pack = Readonly<Record<string, string>>;

const packs: Partial<Record<DataFile['kind'], Promise<Pack>>> = {};

/** The files only some PDF files need: characters of Asian languages, fonts, and picture decoders. */
class Data {
  async fetch({kind, filename}: DataFile): Promise<Uint8Array> {
    packs[kind] ??= readPack(kind).catch((error: unknown) => {
      delete packs[kind];
      throw error;
    });
    const data = (await packs[kind])[filename];
    if (data === undefined) {
      throw new Error(`No ${filename}.`);
    }
    return Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
  }
}

async function readPack(kind: DataFile['kind']): Promise<Pack> {
  const asset = {
    cMapUrl: () => require('../pdfjs-cmaps.txt') as unknown,
    standardFontDataUrl: () => require('../pdfjs-fonts.txt') as unknown,
    wasmUrl: () => require('../pdfjs-wasm.txt') as unknown,
  }[kind]();
  return JSON.parse(await assetText(asset)) as Pack;
}
