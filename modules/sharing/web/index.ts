// The Sharing module on the web: the Web Share API.

import {moduleError} from 'crosstive/src/web';

import type {ShareContent, ShareResult} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Sharing', 'SharingError', code, fields);

/** Extensions for types whose subtype is not one. */
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/svg+xml': 'svg',
  'text/plain': 'txt',
  'video/quicktime': 'mov',
};

let open = false;

/** A MIME type without parameters, as RFC 6838 names them. */
const MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/** A file's name: the last segment of an `https:` URL, or `file`, with an extension from the type. */
function name(uri: string, type: string): string {
  const {protocol, pathname} = new URL(uri);
  const last = decodeURIComponent(pathname.split('/').pop() ?? '');
  const base = (protocol === 'https:' || protocol === 'http:') && last !== '' ? last : 'file';
  if (base.includes('.')) {
    return base;
  }
  const [kind = '', subtype = 'bin'] = type.split(';')[0].split('/');
  return `${base}.${EXTENSIONS[`${kind}/${subtype}`] ?? subtype}`;
}

/** What `navigator.share` takes; rejects with `invalid-content` when the content cannot be read. */
async function shareData(content: ShareContent): Promise<ShareData> {
  const text = content.text || undefined;
  const url = content.url || undefined;
  const mimeType = content.mimeType?.toLowerCase() || undefined;
  if (mimeType !== undefined && !MIME_TYPE.test(mimeType)) {
    throw error('invalid-content', {message: `\`mimeType\` is not a MIME type: ${mimeType}`});
  }
  if (url !== undefined) {
    try {
      new URL(url);
    } catch {
      throw error('invalid-content', {
        message: `\`url\` is not a URL: ${url}`,
      });
    }
  }
  const files = await Promise.all(
    (content.files ?? []).map(async (uri) => {
      try {
        const response = await fetch(uri);
        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`);
        }
        const blob = await response.blob();
        // A server or a `Blob` that does not know the type leaves it empty or generic.
        const known = blob.type !== '' && blob.type !== 'application/octet-stream';
        const type = known ? blob.type : (mimeType ?? blob.type);
        return new File([blob], name(uri, type), {type});
      } catch (thrown) {
        const reason = thrown instanceof Error ? thrown.message : String(thrown);
        throw error('invalid-content', {
          message: `${uri} could not be read: ${reason}`,
        });
      }
    }),
  );
  if (text === undefined && url === undefined && files.length === 0) {
    throw error('invalid-content', {
      message: 'Set `text`, `url`, or `files`.',
    });
  }
  return {
    title: content.title || undefined,
    text,
    url,
    files: files.length > 0 ? files : undefined,
  };
}

/** Whether this browser shares the data; one without `canShare` shares no files. */
function supported(data: ShareData): boolean {
  if (typeof navigator.share !== 'function') {
    return false;
  }
  return typeof navigator.canShare === 'function'
    ? navigator.canShare(data)
    : data.files === undefined;
}

export async function share(content: ShareContent): Promise<ShareResult> {
  const data = await shareData(content);
  if (!supported(data)) {
    throw error('unavailable');
  }
  if (open) {
    throw error('busy');
  }
  open = true;
  try {
    await navigator.share(data);
    return {completed: true, target: null};
  } catch (thrown) {
    if (thrown instanceof DOMException) {
      switch (thrown.name) {
        case 'AbortError':
          return {completed: false, target: null};
        case 'InvalidStateError':
          throw error('busy');
        case 'NotAllowedError':
          throw error('failed', {
            message: `The browser shares only right after a tap or a key press: ${thrown.message}`,
          });
      }
    }
    if (thrown instanceof TypeError) {
      throw error('invalid-content', {message: thrown.message});
    }
    throw error('failed', {
      message: thrown instanceof Error ? thrown.message : String(thrown),
    });
  } finally {
    open = false;
  }
}

export async function canShare(content: ShareContent): Promise<boolean> {
  try {
    return supported(await shareData(content));
  } catch {
    return false;
  }
}
