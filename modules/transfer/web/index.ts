// The Transfer module on the web, over XMLHttpRequest: `fetch` does not tell
// how much of an upload is sent. It gives a file only once all of it arrived,
// so `resume` has nothing to go on from.

import {moduleError} from 'crosstive/src/web';

import type {
  Downloaded,
  DownloadOptions,
  TransferErrorCode,
  TransferProgress,
  UploadAnswer,
  UploadOptions,
} from '../src';
import {readFile, requireWritable, writeFile} from './files';
import {form} from './form';

const PROGRESS_INTERVAL_MS = 100;

const running = new Map<string, Exchange>();
const listeners = new Set<(event: TransferProgress) => void>();

const failure = (code: TransferErrorCode, fields?: Record<string, unknown>) =>
  moduleError('Transfer', 'TransferError', code, fields);

const invalid = (message: string) => failure('invalid-input', {message});

/** One request, from its preparation to its answer, and its progress. */
class Exchange {
  private readonly xhr = new XMLHttpRequest();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private reject: (error: Error) => void = () => {};
  /** Rejects as soon as the transfer fails or is cancelled. */
  private readonly failed = new Promise<never>((_, reject) => {
    this.reject = reject;
  });
  private isOver = false;
  private lastProgress = -Infinity;
  private didReportAll = false;

  constructor(
    private readonly id: string,
    private readonly timeoutMs: number,
  ) {
    // It may fail while nothing waits for it.
    this.failed.catch(() => {});
  }

  /** Waits for `work`, or throws once the transfer is cancelled. */
  until<T>(work: Promise<T>): Promise<T> {
    return Promise.race([this.failed, work]);
  }

  fail(error: Error): void {
    if (!this.isOver) {
      this.isOver = true;
      this.reject(error);
      this.stop();
    }
  }

  /** Sends the request. A download ends at a status outside 200 to 299. */
  send(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: Blob | null,
  ): Promise<XMLHttpRequest> {
    const {xhr} = this;
    const isDownload = body === null;
    const answer = new Promise<XMLHttpRequest>((resolve) => {
      xhr.onload = () => {
        clearTimeout(this.timer);
        resolve(xhr);
      };
    });
    xhr.onerror = () =>
      this.fail(
        failure('network', {
          message: 'The server did not answer, the connection broke, or the server does not allow this site.',
        }),
      );
    xhr.onreadystatechange = () => {
      this.wait();
      const isRefused = xhr.status < 200 || xhr.status > 299;
      if (isDownload && xhr.readyState === XMLHttpRequest.HEADERS_RECEIVED && isRefused) {
        this.fail(failure('http-status', {status: xhr.status}));
      }
    };
    if (!isDownload) {
      // A listener here makes the browser send a preflight, which many servers of
      // plain files refuse. The answer does not tell the end: a server may send
      // one before it has everything.
      xhr.upload.onload = ({loaded}) => this.reportAll(loaded);
    }
    // Bytes of the body that moves: the answer's, or the request's.
    (isDownload ? xhr : xhr.upload).onprogress = ({loaded, total, lengthComputable}) => {
      this.wait();
      const size = lengthComputable ? total : null;
      // A download is complete once its file is written, an upload on `load`.
      if (loaded !== size) {
        this.progress(loaded, size);
      }
    };
    xhr.open(method, url);
    xhr.responseType = isDownload ? 'arraybuffer' : 'text';
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    if (!this.isOver) {
      xhr.send(body);
      this.wait();
    }
    return this.until(answer);
  }

  /** Starts the time without any data again. */
  private wait(): void {
    clearTimeout(this.timer);
    if (!this.isOver && this.timeoutMs > 0 && this.xhr.readyState !== XMLHttpRequest.DONE) {
      // A timer takes at most 2^31 - 1.
      const delay = Math.min(this.timeoutMs, 2 ** 31 - 1);
      this.timer = setTimeout(() => this.fail(failure('timed-out')), delay);
    }
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.xhr.abort();
  }

  private progress(bytes: number, total: number | null): void {
    const now = performance.now();
    if (now - this.lastProgress >= PROGRESS_INTERVAL_MS) {
      this.lastProgress = now;
      this.report(bytes, total);
    }
  }

  /** Reports once that the whole transfer is done. */
  reportAll(bytes: number): void {
    if (!this.didReportAll) {
      this.didReportAll = true;
      this.report(bytes, bytes);
    }
  }

  private report(bytes: number, total: number | null): void {
    if (!this.isOver) {
      for (const listener of [...listeners]) {
        listener({id: this.id, bytes, total});
      }
    }
  }
}

/** Runs `work` as the transfer `id`. */
async function transfer<T>(
  id: string,
  timeoutMs: number | null | undefined,
  work: (exchange: Exchange) => Promise<T>,
): Promise<T> {
  if (running.has(id)) {
    throw failure('busy');
  }
  const exchange = new Exchange(id, timeoutMs ?? 60_000);
  running.set(id, exchange);
  try {
    return await work(exchange);
  } finally {
    // After `cancel` the ID may belong to another transfer.
    if (running.get(id) === exchange) {
      running.delete(id);
    }
  }
}

function requireRequest(text: string, headers: Record<string, string>): void {
  let url: URL | null = null;
  try {
    url = new URL(text);
  } catch {
    // Not a URL at all.
  }
  if (url === null || !['http:', 'https:'].includes(url.protocol)) {
    throw invalid(`"${text}" is not an http:// or https:// URL.`);
  }
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
      throw invalid(`"${name}" is not the name of a header.`);
    }
    if (!isHeaderValue(value)) {
      throw invalid(`The header ${name} holds a character it cannot.`);
    }
  }
}

const isHeaderValue = (value: string) => /^[\t\x20-\x7e]*$/.test(value);

function headersOf(xhr: XMLHttpRequest): Record<string, string> {
  const lines = xhr.getAllResponseHeaders().split('\r\n').filter(Boolean);
  return Object.fromEntries(
    lines.map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
    }),
  );
}

export async function download(
  id: string,
  url: string,
  to: string,
  options: DownloadOptions,
): Promise<Downloaded> {
  const headers = options.headers ?? {};
  requireRequest(url, headers);
  if (options.resume && Object.keys(headers).some((name) => name.toLowerCase() === 'range')) {
    throw invalid('`resume` sets the `Range` header itself.');
  }
  return transfer(id, options.timeoutMs, async (exchange) => {
    const unwritable = (error: Error) => failure('file-unwritable', {message: error.message});
    await exchange.until(
      requireWritable(to).catch((error) => {
        throw unwritable(error);
      }),
    );
    const xhr = await exchange.send('GET', url, headers, null);
    const content = xhr.response as ArrayBuffer | null;
    if (content === null) {
      throw unwritable(new Error('The browser has too little memory for this file.'));
    }
    // Read before the write: a `cancel` during it empties the request.
    const downloaded = {uri: to, size: content.byteLength, status: xhr.status, headers: headersOf(xhr)};
    try {
      await writeFile(to, new Uint8Array(content));
    } catch (error) {
      throw unwritable(error as Error);
    }
    exchange.reportAll(downloaded.size);
    return downloaded;
  });
}

export async function upload(
  id: string,
  uri: string,
  url: string,
  options: UploadOptions,
): Promise<UploadAnswer> {
  const headers = {...options.headers};
  requireRequest(url, headers);
  if (options.fields != null && options.field == null) {
    throw invalid("`fields` needs `field`, the name of the file's field.");
  }
  if (options.mimeType != null && !isHeaderValue(options.mimeType)) {
    throw invalid('`mimeType` holds a character a header cannot.');
  }
  return transfer(id, options.timeoutMs, async (exchange) => {
    const file = await exchange.until(
      readFile(uri).catch(() => {
        throw failure('file-unreadable');
      }),
    );
    const type = options.mimeType ?? file.type;
    const sent = Object.keys(headers).filter((name) => name.toLowerCase() === 'content-type');
    let body = file.content;
    if (options.field != null) {
      const made = form(options.fields ?? {}, options.field, options.fileName ?? file.name, type, body);
      sent.forEach((name) => delete headers[name]);
      headers['Content-Type'] = made.contentType;
      body = made.body;
    } else if (sent.length === 0) {
      headers['Content-Type'] = type;
    }
    const method = (options.method ?? 'post').toUpperCase();
    const xhr = await exchange.send(method, url, headers, body);
    if (body.size === 0) {
      exchange.reportAll(0);
    }
    return {status: xhr.status, headers: headersOf(xhr), body: xhr.responseText};
  });
}

export async function cancel(id: string): Promise<void> {
  const exchange = running.get(id);
  // Gone at once, so the app can use the ID again right away.
  running.delete(id);
  exchange?.fail(failure('cancelled'));
}

export function onProgressed(listener: (event: TransferProgress) => void): {remove(): void} {
  listeners.add(listener);
  return {remove: () => void listeners.delete(listener)};
}
