// The Clipboard module on the web: the asynchronous Clipboard API. Browsers
// give it only to a focused page in a secure context, and most ask the user
// before a page reads.

import {moduleError} from 'crosstive/src/web';

import type {ClipboardContents, ClipboardImage} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}): Error =>
  moduleError('Clipboard', 'ClipboardError', code, fields);

/** The browser's clipboard, or `not-allowed` where a page has none. */
function clipboard(): Clipboard {
  if (navigator.clipboard) {
    return navigator.clipboard;
  }
  // Browsers leave it out of pages served over plain HTTP.
  throw window.isSecureContext
    ? error('failed', {message: 'This browser has no Clipboard API.'})
    : error('not-allowed');
}

/** What the browser threw, as a module error. */
function failure(thrown: unknown): Error {
  if (thrown instanceof DOMException && (thrown.name === 'NotAllowedError' || thrown.name === 'SecurityError')) {
    return error('not-allowed');
  }
  return error('failed', {
    message: thrown instanceof Error ? thrown.message : String(thrown),
  });
}

async function using<T>(work: (clipboard: Clipboard) => Promise<T>): Promise<T> {
  const target = clipboard();
  try {
    return await work(target);
  } catch (thrown) {
    throw failure(thrown);
  }
}

/** The first blob of a type `accepts` takes, from what the clipboard holds. */
async function blob(items: ClipboardItems, accepts: (type: string) => boolean): Promise<Blob | null> {
  for (const item of items) {
    const type = item.types.find(accepts);
    if (type) {
      return item.getType(type);
    }
  }
  return null;
}

/** The longest side, in pixels, of a PNG the module makes; a larger picture is scaled down. */
const MAX_SIDE = 4096;

/** `picture` as PNG, the one picture format every browser writes, within `MAX_SIDE`. */
async function png(picture: Blob): Promise<{blob: Blob; width: number; height: number}> {
  const bitmap = await createImageBitmap(picture);
  const fit = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * fit));
  const height = Math.max(1, Math.round(bitmap.height * fit));
  if (picture.type === 'image/png' && fit === 1) {
    bitmap.close();
    return {blob: picture, width, height};
  }
  // Safari on iPhone draws no canvas larger than 4096 × 4096 pixels.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const encoded = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!encoded) {
    throw new Error('The browser could not encode the picture as PNG.');
  }
  return {blob: encoded, width, height};
}

export function text(): Promise<string | null> {
  // Empty text is what `clear` leaves.
  return using(async (target) => (await target.readText()) || null);
}

export function setText(value: string): Promise<void> {
  return using((target) => target.writeText(value));
}

export function html(): Promise<string | null> {
  return using(async (target) => {
    const found = await blob(await target.read(), (type) => type === 'text/html');
    return (await found?.text()) || null;
  });
}

export function setHtml(markup: string, plain: string): Promise<void> {
  return using((target) =>
    target.write([
      new ClipboardItem({
        'text/html': new Blob([markup], {type: 'text/html'}),
        'text/plain': new Blob([plain], {type: 'text/plain'}),
      }),
    ]),
  );
}

export function image(): Promise<ClipboardImage | null> {
  return using(async (target) => {
    const found = await blob(await target.read(), (type) => type.startsWith('image/'));
    if (!found) {
      return null;
    }
    const picture = await png(found);
    return {
      uri: URL.createObjectURL(picture.blob),
      width: picture.width,
      height: picture.height,
    };
  });
}

export async function setImage(uri: string): Promise<void> {
  const target = clipboard();
  // The PNG is handed over as a promise, so the write starts while the tap that
  // asked for it still counts: Safari refuses a write that starts later.
  const picture = fetch(uri)
    .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
    .then(png)
    .then(({blob: encoded}) => encoded);
  // The browser may refuse the write before it reads the picture; a failure is still read below.
  picture.catch(() => undefined);
  try {
    await target.write([new ClipboardItem({'image/png': picture})]);
  } catch (thrown) {
    const readable = await picture.then(
      () => true,
      () => false,
    );
    throw readable ? failure(thrown) : error('image-unreadable');
  }
}

export async function contents(): Promise<ClipboardContents> {
  // Only a page the user already let read sees the types without a prompt.
  // TypeScript's DOM types leave out this name, which Chromium answers.
  const permission = await navigator.permissions
    ?.query({name: 'clipboard-read' as PermissionName})
    .then((status) => status.state)
    .catch(() => 'unsupported');
  if (permission !== 'granted') {
    throw error('not-allowed');
  }
  return using(async (target) => {
    const types = (await target.read()).flatMap((item) => item.types);
    return {
      text: types.some((type) => type === 'text/plain' || type === 'text/uri-list'),
      html: types.includes('text/html'),
      image: types.some((type) => type.startsWith('image/')),
    };
  });
}

export function clear(): Promise<void> {
  // The API has no call that empties the clipboard; empty text replaces what it holds.
  return using((target) => target.writeText(''));
}
