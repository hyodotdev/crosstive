// The Pdf module on the web: pdf.js, which loads with the first file.

import {createElement, useEffect, useImperativeHandle, useRef} from 'react';
import {CrosstiveError} from 'crosstive';
import {moduleError, type WebView} from 'crosstive/src/web';

import type {
  PdfFailureReason,
  PdfInfo,
  PdfImage,
  PdfRenderOptions,
  PdfViewEvents,
  PdfViewHandle,
  PdfViewProps,
} from '../src';
import {loadPdfJs, openFile, type OpenFile} from './engine/load';
import type {PdfDocument, PdfPage} from './engine/types';
import {Pages} from './pages';

const error = (code: string, fields: Record<string, unknown> = {}) => moduleError('Pdf', 'PdfError', code, fields);

/** The longest side a picture can have in every browser. */
const LONGEST_SIDE = 16384;

export async function info(uri: string, password?: string | null): Promise<PdfInfo> {
  return read(uri, password, describe);
}

export async function text(uri: string, page: number, password?: string | null): Promise<string> {
  return read(uri, password, async (document) => {
    const {items} = await (await pageOf(document, page)).getTextContent();
    return items.map(({str, hasEOL}) => (str ?? '') + (hasEOL ? '\n' : '')).join('');
  });
}

export async function render(uri: string, page: number, options?: PdfRenderOptions | null): Promise<PdfImage> {
  return read(uri, options?.password, async (document) => {
    const shown = await pageOf(document, page);
    const {width, height} = shown.getViewport({scale: 1});
    const longest = Math.min(Math.max(options?.maxSize ?? 2048, 1), LONGEST_SIDE);
    const viewport = shown.getViewport({scale: longest / Math.max(width, height)});
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = Math.max(Math.round(viewport.width), 1);
    canvas.height = Math.max(Math.round(viewport.height), 1);
    await shown.render({canvas, viewport}).promise;
    const file = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (file === null) {
      throw error('failed', {message: 'The browser could not write the picture.'});
    }
    return {uri: URL.createObjectURL(file), width: canvas.width, height: canvas.height};
  });
}

async function read<T>(
  uri: string,
  password: string | null | undefined,
  use: (document: PdfDocument) => Promise<T>,
): Promise<T> {
  const library = await loadPdfJs().catch((cause: unknown) => {
    throw error('failed', {message: String(cause)});
  });
  const file = await openFile(library, uri, password).catch((cause: unknown) => {
    throw error(reasonOf(cause, uri));
  });
  try {
    return await use(file.document);
  } catch (cause) {
    // The file is there, so what pdf.js throws now is about a damaged page.
    throw cause instanceof CrosstiveError ? cause : error('unreadable');
  } finally {
    file.close();
  }
}

async function pageOf(document: PdfDocument, page: number): Promise<PdfPage> {
  if (page >= document.numPages) {
    throw error('invalid-input', {message: `There is no page ${page}.`});
  }
  return document.getPage(page + 1);
}

async function describe(document: PdfDocument): Promise<PdfInfo> {
  const [first, {info: own}] = await Promise.all([document.getPage(1), document.getMetadata()]);
  const {width, height} = first.getViewport({scale: 1});
  const line = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
  return {pageCount: document.numPages, width, height, title: line(own.Title), author: line(own.Author)};
}

/** What an error of pdf.js means for the app. */
function reasonOf(cause: unknown, uri: string): PdfFailureReason {
  switch ((cause as Error).name) {
    case 'PasswordException':
      return 'wrong-password';
    case 'InvalidPDFException':
      return 'unreadable';
    // The server answered.
    case 'ResponseException':
      return 'not-found';
    default:
      return URL.parse(uri, location.href)?.protocol.startsWith('http') ? 'network' : 'not-found';
  }
}

export const PdfView: WebView<PdfViewProps, PdfViewEvents, PdfViewHandle> = ({ref, ...props}) => {
  const {uri, password, pageGap, maxZoom} = props;
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef<Partial<PdfViewProps & PdfViewEvents>>(props);
  const pages = useRef<Pages | null>(null);
  /** The page to show once the file is open. */
  const waiting = useRef<number | null>(null);

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    let file: OpenFile | null = null;
    let isOver = false;
    waiting.current = null;
    const open = async () => {
      const library = await loadPdfJs();
      const opened = await openFile(library, uri ?? '', password);
      if (isOver) {
        opened.close();
        return;
      }
      file = opened;
      const [about, sizes] = await Promise.all([describe(opened.document), Pages.measure(opened.document)]);
      if (isOver || !box.current) {
        return;
      }
      latest.current.onLoaded?.(about);
      const {initialPage} = latest.current;
      pages.current = new Pages(library, opened.document, sizes, box.current, waiting.current ?? initialPage ?? 0, latest);
    };
    open().catch((cause: unknown) => {
      if (!isOver) {
        const reason = file ? 'unreadable' : reasonOf(cause, uri ?? '');
        // A missing password is a question for the user, not a fault.
        if (reason !== 'wrong-password') {
          console.warn('Crosstive could not open the PDF file.', cause);
        }
        latest.current.onFailed?.({reason});
      }
    });
    return () => {
      isOver = true;
      pages.current?.close();
      pages.current = null;
      file?.close();
    };
  }, [uri, password]);

  useEffect(() => pages.current?.arrange(), [pageGap, maxZoom]);

  useImperativeHandle(
    ref,
    () => ({
      goToPage: (page) => {
        waiting.current = page;
        pages.current?.show(page);
      },
    }),
    [],
  );

  return createElement('div', {
    ref: box,
    // The browser scrolls, and two fingers zoom the pages instead of the site.
    style: {position: 'relative', width: '100%', height: '100%', overflow: 'auto', touchAction: 'pan-x pan-y'},
  });
};
