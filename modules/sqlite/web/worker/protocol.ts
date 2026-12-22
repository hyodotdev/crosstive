// What the page and its worker send each other.

import type {Json} from 'crosstive';

import type {RunResult, SqliteErrorCode, SqliteModule, Statement} from '../../src';

export type {Json, RunResult, Statement};

/** What the worker runs: the module's members, with the content of a file for its URI. */
export type Members = Omit<SqliteModule, 'run' | 'query' | 'importFile' | 'exportFile'> & {
  run(database: string, sql: string, parameters: Json[]): Promise<RunResult>;
  query(database: string, sql: string, parameters: Json[]): Promise<Record<string, Json>[]>;
  importBytes(database: string, bytes: Uint8Array, replaces: boolean): Promise<void>;
  exportBytes(database: string): Promise<Uint8Array>;
};

/** The first message to the worker. */
export interface Setup {
  /** URL of `sqlite3.wasm`. */
  wasm: string;
  /** Where the browser's files for the site hold the databases. */
  directory: string;
}

/** Every later message to the worker. */
export interface Call {
  id: number;
  member: keyof Members;
  args: unknown[];
}

export interface Failure {
  code: SqliteErrorCode;
  message: string;
}

/** What the worker sends back for a call. */
export type Answer = {id: number; value: unknown} | {id: number; failure: Failure};
