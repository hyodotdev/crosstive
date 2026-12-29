// The Sqlite module on the web: SQLite's own WebAssembly build in a worker,
// over the files the browser keeps for the site.

import {moduleError, runningApp} from 'crosstive/src/web';
import type {Json} from 'crosstive';

import type {ImportOptions, RunResult, Statement} from '../src';
import {engine} from './engine';
import {readDatabase, requireWritable, writeFile} from './files';
import type {Answer, Call, Failure, Members, Setup} from './worker/protocol';

type Settle = {resolve: (value: never) => void; reject: (error: Error) => void};

const calls = new Map<number, Settle>();
let nextId = 1;
let worker: Worker | null = null;
/** Settles when the imports asked for so far are done, so a later call finds the database. */
let importing: Promise<unknown> = Promise.resolve();

const error = ({code, message}: Failure) => moduleError('Sqlite', 'SqliteError', code, {message});

function start(): Worker {
  const app = runningApp();
  const url = URL.createObjectURL(new Blob([engine], {type: 'text/javascript'}));
  const started = new Worker(url, {name: 'crosstive-sqlite'});
  started.onmessage = ({data}: MessageEvent<Answer>) => {
    const call = calls.get(data.id);
    calls.delete(data.id);
    if ('failure' in data) {
      call?.reject(error(data.failure));
    } else {
      call?.resolve(data.value as never);
    }
  };
  started.onerror = (event) => {
    // The next call starts another.
    worker = null;
    started.terminate();
    const message = event.message || 'The browser did not start a worker from a `blob:` URL.';
    for (const {reject} of calls.values()) {
      reject(error({code: 'failed', message}));
    }
    calls.clear();
  };
  const setup: Setup = {
    wasm: new URL(app.wasmUrl(require('./sqlite3.wasm')), document.baseURI).href,
    directory: `crosstive/${encodeURIComponent(app.storage)}/sqlite`,
  };
  started.postMessage(setup);
  return started;
}

function post<Name extends keyof Members>(
  member: Name,
  ...args: Parameters<Members[Name]>
): ReturnType<Members[Name]> {
  return new Promise((resolve, reject) => {
    worker ??= start();
    const id = nextId++;
    calls.set(id, {resolve, reject});
    worker.postMessage({id, member, args} satisfies Call);
  }) as ReturnType<Members[Name]>;
}

async function call<Name extends keyof Members>(
  member: Name,
  ...args: Parameters<Members[Name]>
): Promise<Awaited<ReturnType<Members[Name]>>> {
  await importing;
  return await post(member, ...args);
}

function named(database: string): string {
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(database)) {
    throw moduleError('Sqlite', 'SqliteError', 'invalid-input', {
      message: `\`${database}\` cannot name a database.`,
    });
  }
  return database;
}

export const run = async (database: string, sql: string, parameters: Json[] | null): Promise<RunResult> =>
  call('run', named(database), sql, parameters ?? []);

export const query = async <Row>(
  database: string,
  sql: string,
  parameters: Json[] | null,
): Promise<Row[]> => (await call('query', named(database), sql, parameters ?? [])) as Row[];

export const transaction = async (database: string, statements: Statement[]): Promise<RunResult[]> =>
  call('transaction', named(database), statements);

export const migrate = async (database: string, steps: string[]): Promise<number> =>
  call('migrate', named(database), steps);

export const close = async (database: string): Promise<void> => call('close', named(database));

export const remove = async (database: string): Promise<void> => call('remove', named(database));

export const databases = async (): Promise<string[]> => call('databases');

const reasonOf = (thrown: unknown) => (thrown instanceof Error ? thrown.message : String(thrown));

export async function importFile(
  database: string,
  from: string,
  options: ImportOptions,
): Promise<void> {
  const name = named(database);
  if (!/^(file:\/\/|blob:)/.test(from)) {
    throw error({code: 'invalid-input', message: `${from} is not a file:// URI.`});
  }
  const imported = importing.then(async () => {
    const bytes = await readDatabase(from).catch((thrown) => {
      throw error({code: 'unreadable', message: reasonOf(thrown)});
    });
    await post('importBytes', name, bytes, options.replace === true);
  });
  importing = imported.catch(() => undefined);
  await imported;
}

export async function exportFile(database: string, to: string): Promise<void> {
  // First, so it holds what the calls before it wrote and nothing later.
  const bytes = await call('exportBytes', named(database));
  await requireWritable(to).catch((thrown) => {
    throw error({code: 'invalid-input', message: reasonOf(thrown)});
  });
  await writeFile(to, bytes).catch((thrown) => {
    throw error({code: 'failed', message: reasonOf(thrown)});
  });
}
