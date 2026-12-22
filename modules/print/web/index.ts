// The Print module on the web: the browser's own print dialog, for a frame nobody sees.

import {moduleError} from 'crosstive/src/web';

import type {PrintOptions} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Print', 'PrintError', code, fields);

/** How long the content may take to load what it links to, in milliseconds. */
const LIMIT = 30_000;

/** A picture as large as the page, whole. A little less high, so no browser adds an empty page. */
const PICTURE_STYLE =
  'html,body{margin:0}img{display:block;width:100%;height:98vh;object-fit:contain}';

let open = false;

/** Stays until the next print: some browsers still read it after their dialog opened. */
let last: {frame: HTMLIFrameElement; release: () => void} | undefined;

function message(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

async function whileOpen(work: () => Promise<void>): Promise<null> {
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    throw error('unavailable');
  }
  if (open) {
    throw error('busy');
  }
  open = true;
  try {
    await work();
    // No browser tells whether the user printed.
    return null;
  } finally {
    open = false;
  }
}

async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          error('failed', {
            message: `The content did not load within ${LIMIT / 1000} seconds.`,
          }),
        ),
      LIMIT,
    );
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Loads a frame off the screen. `release` runs once the next print replaces it. */
async function load(
  fill: (frame: HTMLIFrameElement) => void,
  release: () => void = () => {},
): Promise<HTMLIFrameElement> {
  last?.frame.remove();
  last?.release();
  const frame = document.createElement('iframe');
  last = {frame, release};
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // With `display: none` some browsers print an empty page.
  frame.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  fill(frame);
  await inTime(
    new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      document.body.append(frame);
    }),
  );
  return frame;
}

/** Waits for what the `load` event does not: pictures put off until someone scrolls, and fonts. */
async function settle(page: Document): Promise<void> {
  const pictures = [...page.images];
  for (const picture of pictures) {
    picture.loading = 'eager';
  }
  // A missing picture prints as one.
  await Promise.all(pictures.map((picture) => picture.decode().catch(() => {})));
  await page.fonts.ready;
}

/** Opens the print dialog for the frame and returns once it is closed, as far as the browser tells. */
async function print(frame: HTMLIFrameElement, name: string | null | undefined): Promise<void> {
  const target = frame.contentWindow;
  if (target === null) {
    throw error('failed', {message: 'The page removed the frame that prints.'});
  }
  const title = document.title;
  if (name) {
    // Some browsers name the job after the page, some after the frame.
    document.title = name;
  }
  const waiting = new AbortController();
  try {
    await new Promise<void>((resolve, reject) => {
      const {signal} = waiting;
      let told = false;
      try {
        target.addEventListener('beforeprint', () => (told = true), {signal});
        target.addEventListener('afterprint', () => resolve(), {signal});
        target.print();
      } catch (thrown) {
        // The browser shows a PDF in a viewer of its own that a page cannot reach.
        const isForeign = thrown instanceof DOMException && thrown.name === 'SecurityError';
        reject(isForeign ? error('unavailable') : error('failed', {message: message(thrown)}));
        return;
      }
      // Most browsers return after the dialog closed. The dialog takes every tap and key press, so
      // one that reaches the page says the same.
      for (const type of ['pointerdown', 'keydown']) {
        window.addEventListener(type, () => resolve(), {signal, capture: true});
      }
      setTimeout(() => {
        if (!told) {
          resolve();
        }
      }, 1000);
    });
  } finally {
    waiting.abort();
    if (name) {
      document.title = title;
    }
  }
}

async function printPage(html: string, options: PrintOptions, release?: () => void): Promise<void> {
  const frame = await load((created) => {
    // The HTML shares the app's origin, so its scripts stay off.
    created.setAttribute('sandbox', 'allow-same-origin allow-modals');
    created.srcdoc = html;
  }, release);
  const page = frame.contentDocument;
  if (page === null) {
    throw error('failed', {message: 'The browser did not load the HTML.'});
  }
  if (options.landscape) {
    const style = page.createElement('style');
    style.textContent = '@page{size:landscape}';
    // First, so a size the HTML sets itself wins.
    page.head.prepend(style);
  }
  if (options.name) {
    page.title = options.name;
  }
  await inTime(settle(page));
  await print(frame, options.name);
}

export function html(content: string, options: PrintOptions): Promise<boolean | null> {
  return whileOpen(() => printPage(content, options));
}

/** The file, or `undefined` for one on a server that lets pages show it but not read it. */
async function read(uri: string): Promise<Blob | undefined> {
  let response: Response;
  try {
    response = await fetch(uri);
  } catch {
    if (/^https?:/i.test(uri)) {
      return undefined;
    }
    throw error('unreadable');
  }
  if (!response.ok) {
    throw error('unreadable');
  }
  try {
    return await response.blob();
  } catch {
    throw error('unreadable');
  }
}

async function printPicture(
  source: string,
  options: PrintOptions,
  release?: () => void,
): Promise<void> {
  const picture = new Image();
  picture.src = source;
  try {
    await inTime(picture.decode());
  } catch (thrown) {
    release?.();
    throw thrown instanceof DOMException ? error('unreadable') : thrown;
  }
  const page = document.implementation.createHTMLDocument();
  const style = page.createElement('style');
  style.textContent = PICTURE_STYLE;
  page.head.append(style);
  const shown = page.createElement('img');
  shown.src = source;
  page.body.append(shown);
  await printPage(`<!doctype html>${page.documentElement.outerHTML}`, options, release);
}

async function printPdf(file: Blob, options: PrintOptions): Promise<void> {
  if (navigator.pdfViewerEnabled === false) {
    throw error('unavailable');
  }
  // The viewer goes by the type, which a server may not know.
  const source = URL.createObjectURL(new Blob([file], {type: 'application/pdf'}));
  const frame = await load(
    (created) => {
      created.src = source;
    },
    () => URL.revokeObjectURL(source),
  );
  await print(frame, options.name);
}

export function file(uri: string, options: PrintOptions): Promise<boolean | null> {
  return whileOpen(async () => {
    const content = await inTime(read(uri));
    if (content === undefined) {
      return printPicture(new URL(uri, document.baseURI).href, options);
    }
    // A PDF may start with a few other bytes.
    if ((await content.slice(0, 1024).text()).includes('%PDF-')) {
      return printPdf(content, options);
    }
    const source = URL.createObjectURL(content);
    return printPicture(source, options, () => URL.revokeObjectURL(source));
  });
}
