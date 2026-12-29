// The worker that runs SQLite: the browser opens files for reading and writing
// at once only there. `build.sh` bundles it into `web/engine.ts`.

import sqlite3InitModule, {type Database, type SAHPoolUtil, type Sqlite3Static} from '@sqlite.org/sqlite-wasm';

import type {Answer, Call, Failure, Json, Members, RunResult, Setup, Statement} from './protocol';

/** Keeps `notes-journal`, a database, apart from the journal SQLite writes for `notes`. */
const SUFFIX = '.sqlite';
/** How long a call waits for another tab to hand the files over. */
const WAIT_MS = 5000;
/** SQLite's result codes. */
const CONSTRAINT = 19;
const AUTH = 23;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {ignoreBOM: true});

/** What a call fails with. */
class SqliteFailure extends Error {
  constructor(
    readonly code: Failure['code'],
    message: string,
  ) {
    super(message);
  }
}

const pathOf = (name: string) => `/${name}${SUFFIX}`;

/** The browser's storage for the site, and SQLite over it. */
class Storage {
  private sqlite: Sqlite3Static | null = null;
  private pool: SAHPoolUtil | null = null;
  /** Gives the files to the next tab that waits. `null` while this tab lacks them. */
  private release: (() => void) | null = null;
  private readonly tabs: BroadcastChannel;
  private readonly open = new Map<string, Connection>();
  /** Another tab waits for the files. */
  private wanted = false;

  constructor(
    private readonly setup: Setup,
    private readonly isIdle: () => boolean,
  ) {
    this.tabs = new BroadcastChannel(setup.directory);
    this.tabs.onmessage = () => {
      this.wanted = true;
      this.handOver();
    };
  }

  /** The library, with this tab holding the files. */
  async take(): Promise<{sqlite: Sqlite3Static; pool: SAHPoolUtil}> {
    if (this.release === null) {
      await this.lock();
      try {
        await this.openFiles();
      } catch (error) {
        this.release!();
        this.release = null;
        throw error;
      }
    }
    return {sqlite: this.sqlite!, pool: this.pool!};
  }

  /** Lets a waiting tab have the files, once no call and no database needs them. */
  handOver(): void {
    if (!this.wanted || this.release === null || !this.isIdle()) {
      return;
    }
    if ([...this.open.values()].some((connection) => connection.mustStay)) {
      return;
    }
    for (const name of [...this.open.keys()]) {
      this.close(name);
    }
    this.pool!.pauseVfs();
    this.release();
    this.release = null;
    this.wanted = false;
  }

  async database(name: string): Promise<Connection> {
    const {sqlite, pool} = await this.take();
    const present = this.open.get(name);
    if (present !== undefined) {
      return present;
    }
    await this.reserve(pool, name);
    const connection = new Connection(sqlite, new pool.OpfsSAHPoolDb(pathOf(name)));
    this.open.set(name, connection);
    return connection;
  }

  /** Makes a database of the content of a SQLite file. */
  async importBytes(name: string, bytes: Uint8Array, replaces: boolean): Promise<void> {
    const {pool} = await this.take();
    if (this.names(pool).includes(name)) {
      if (!replaces) {
        throw new SqliteFailure('exists', 'A database with this name is there already.');
      }
      return this.replace(name, bytes);
    }
    await this.reserve(pool, name);
    try {
      await pool.importDb(pathOf(name), bytes);
      // Opening it reads the tables, so a file that was cut short fails here.
      await this.database(name);
    } catch (error) {
      await this.remove(name);
      throw new SqliteFailure('unreadable', reasonOf(error));
    }
  }

  /** Copies the content of a SQLite file into a database, all or nothing. */
  private async replace(name: string, bytes: Uint8Array): Promise<void> {
    const {sqlite, pool} = await this.take();
    const copy = `${pathOf(name)}-copy`;
    pool.unlink(copy);
    await this.reserve(pool, name);
    let source: Connection | null = null;
    try {
      try {
        await pool.importDb(copy, bytes);
        source = new Connection(sqlite, new pool.OpfsSAHPoolDb(copy));
      } catch (error) {
        throw new SqliteFailure('unreadable', reasonOf(error));
      }
      // Rolls back what `BEGIN` left open.
      this.close(name);
      (await this.database(name)).copyFrom(source);
    } finally {
      source?.close();
      pool.unlink(copy);
      pool.unlink(`${copy}-journal`);
    }
  }

  /** The content of a SQLite file with everything in a database. */
  async exportBytes(name: string): Promise<Uint8Array> {
    const connection = await this.database(name);
    const {pool} = await this.take();
    const copy = `${pathOf(name)}-copy`;
    // One is left when the page closed in the middle of an export.
    pool.unlink(copy);
    try {
      connection.run('VACUUM INTO ?', [copy]);
      return pool.exportFile(copy);
    } finally {
      pool.unlink(copy);
    }
  }

  /** Makes room for `name`, since the pool cannot grow while SQLite runs. */
  private async reserve(pool: SAHPoolUtil, name: string): Promise<void> {
    const names = new Set([...this.names(pool), name]);
    // A file and a journal for each, and spares.
    await pool.reserveMinimumCapacity(names.size * 2 + 2);
  }

  close(name: string): void {
    this.open.get(name)?.close();
    this.open.delete(name);
  }

  async remove(name: string): Promise<void> {
    const {pool} = await this.take();
    this.close(name);
    pool.unlink(pathOf(name));
    pool.unlink(`${pathOf(name)}-journal`);
  }

  async list(): Promise<string[]> {
    return this.names((await this.take()).pool).sort();
  }

  private names(pool: SAHPoolUtil): string[] {
    return pool
      .getFileNames()
      .filter((path) => path.endsWith(SUFFIX))
      .map((path) => path.slice(1, -SUFFIX.length));
  }

  /** Waits until this tab may use the files. */
  private async lock(): Promise<void> {
    if (navigator.locks === undefined || navigator.storage?.getDirectory === undefined) {
      throw new SqliteFailure('unavailable', 'This browser keeps no files for the site.');
    }
    this.wanted = false;
    this.tabs.postMessage('take');
    const signal = AbortSignal.timeout(WAIT_MS);
    try {
      this.release = await new Promise<() => void>((resolve, reject) => {
        navigator.locks
          .request(this.setup.directory, {signal}, () => new Promise<void>((done) => resolve(done)))
          .catch(reject);
      });
    } catch {
      throw new SqliteFailure('failed', 'Another tab of this site is using the databases.');
    }
  }

  private async openFiles(): Promise<void> {
    try {
      await navigator.storage.getDirectory();
    } catch (error) {
      throw new SqliteFailure('unavailable', `This browser keeps no files for the site: ${reasonOf(error)}`);
    }
    this.sqlite ??= await this.load();
    // The browser may take a moment to free the files of a tab that closed.
    for (let attempt = 1; ; attempt++) {
      try {
        if (this.pool === null) {
          const options = {
            name: 'crosstive',
            directory: this.setup.directory,
            // Without this a file another tab holds would delete every database.
            preserveOnInitFailure: true,
            // The package's types lack this one; its documentation has it.
            forceReinitIfPreviouslyFailed: true,
          };
          this.pool = await this.sqlite.installOpfsSAHPoolVfs(options);
        } else {
          await this.pool.unpauseVfs();
        }
        return;
      } catch (error) {
        if (!('createSyncAccessHandle' in FileSystemFileHandle.prototype)) {
          throw new SqliteFailure('unavailable', 'This browser keeps no files for the site.');
        }
        if (attempt === 20) {
          throw new SqliteFailure('failed', `The browser did not open the databases: ${reasonOf(error)}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  private async load(): Promise<Sqlite3Static> {
    Object.assign(globalThis, {
      // The file systems this module does not use need headers most hosts do not send.
      sqlite3ApiConfig: {disable: {vfs: {opfs: true, 'opfs-vfs': true, 'opfs-wl': true, kvvfs: true}}},
    });
    const response = await fetch(this.setup.wasm);
    if (!response.ok) {
      throw new SqliteFailure('failed', `SQLite did not load: ${response.status} for ${this.setup.wasm}`);
    }
    const module = await WebAssembly.compile(await response.arrayBuffer());
    // The package's types leave the options out.
    const init: (options: object) => Promise<Sqlite3Static> = sqlite3InitModule;
    return init({
      instantiateWasm(imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) {
        void WebAssembly.instantiate(module, imports).then(done);
        return {};
      },
    });
  }
}

/** One open database. */
class Connection {
  /** Whether the statements belong to `atomically`, which ends the transaction itself. */
  private isAtomic = false;

  constructor(
    private readonly sqlite: Sqlite3Static,
    private readonly database: Database,
  ) {
    const {capi} = sqlite;
    try {
      // Text in double quotes works, as it does on iOS and Android.
      for (const option of [capi.SQLITE_DBCONFIG_DQS_DML, capi.SQLITE_DBCONFIG_DQS_DDL]) {
        this.check(capi.sqlite3_db_config(database, option, 1, 0));
      }
      this.execute('PRAGMA foreign_keys = ON');
      // Reads the file, so one that is no database fails here.
      this.execute('SELECT 1 FROM sqlite_schema LIMIT 1');
    } catch (error) {
      this.close();
      throw error;
    }
    // A COMMIT inside the work of `atomically` would end the transaction half way.
    capi.sqlite3_set_authorizer(
      database,
      (_, action) =>
        this.isAtomic && action === capi.SQLITE_TRANSACTION ? capi.SQLITE_DENY : capi.SQLITE_OK,
      0,
    );
  }

  /** Whether closing it would undo what the app set: a transaction, or foreign keys off for a migration. */
  get mustStay(): boolean {
    return this.inTransaction || this.query('PRAGMA foreign_keys', [])[0].foreign_keys === 0;
  }

  private get inTransaction(): boolean {
    return this.sqlite.capi.sqlite3_get_autocommit(this.database) === 0;
  }

  /** Rolls back a transaction that is still open. */
  close(): void {
    this.database.close();
  }

  run(sql: string, parameters: Json[]): RunResult {
    const {capi} = this.sqlite;
    const before = capi.sqlite3_total_changes(this.database);
    this.prepared(sql, parameters, (statement) => {
      while (this.step(statement)) {}
    });
    // A statement that changes no rows leaves the count of the one before it.
    const changed = capi.sqlite3_total_changes(this.database) !== before;
    return {
      changes: changed ? capi.sqlite3_changes(this.database) : 0,
      lastInsertId: Number(capi.sqlite3_last_insert_rowid(this.database)),
    };
  }

  query(sql: string, parameters: Json[]): Record<string, Json>[] {
    const {capi} = this.sqlite;
    return this.prepared(sql, parameters, (statement) => {
      const rows: Record<string, Json>[] = [];
      let names: string[] = [];
      while (this.step(statement)) {
        // Read after the first step, which may prepare the statement again.
        if (rows.length === 0) {
          const count = capi.sqlite3_column_count(statement);
          names = Array.from({length: count}, (_, index) => capi.sqlite3_column_name(statement, index));
        }
        rows.push(Object.fromEntries(names.map((name, index) => [name, this.value(statement, index)])));
      }
      return rows;
    });
  }

  /** Replaces everything with what `source` holds, in one transaction. */
  copyFrom(source: Connection): void {
    const {capi} = this.sqlite;
    const backup = capi.sqlite3_backup_init(this.database, 'main', source.database, 'main');
    if (backup !== 0) {
      capi.sqlite3_backup_step(backup, -1);
      capi.sqlite3_backup_finish(backup);
    }
    this.check(capi.sqlite3_errcode(this.database));
  }

  transaction(statements: Statement[]): RunResult[] {
    return this.atomically(() => statements.map(({sql, parameters}) => this.run(sql, parameters ?? [])));
  }

  migrate(steps: string[]): number {
    const done = Number(this.query('PRAGMA user_version', [])[0].user_version);
    if (done < 0) {
      throw new SqliteFailure('failed', `\`user_version\` is ${done}, not a count of steps.`);
    }
    if (done > steps.length) {
      throw new SqliteFailure(
        'newer-database',
        'A newer version of the app made the database: it has run more steps than `migrate` was given.',
      );
    }
    if (done === steps.length) {
      return 0;
    }
    this.atomically(() => {
      for (let index = done; index < steps.length; index++) {
        try {
          this.each(steps[index], (statement) => {
            while (this.step(statement)) {}
          });
        } catch (error) {
          if (error instanceof SqliteFailure) {
            error.message = `Step ${index + 1}: ${error.message}`;
          }
          throw error;
        }
      }
      this.execute(`PRAGMA user_version = ${steps.length}`);
    });
    return steps.length - done;
  }

  /** Runs `work` in one transaction, which a throw rolls back. */
  private atomically<T>(work: () => T): T {
    this.execute('BEGIN IMMEDIATE');
    try {
      let value: T;
      this.isAtomic = true;
      try {
        value = work();
      } finally {
        this.isAtomic = false;
      }
      this.execute('COMMIT');
      return value;
    } catch (error) {
      try {
        // Some errors, such as full storage, have rolled it back already.
        if (this.inTransaction) {
          this.execute('ROLLBACK');
        }
      } catch {
        // The first error says what went wrong.
      }
      throw error;
    }
  }

  private execute(sql: string): void {
    this.each(sql, (statement) => {
      while (this.step(statement)) {}
    });
  }

  /** Prepares the one statement of `sql` with its parameters for `work`. */
  private prepared<T>(sql: string, parameters: Json[], work: (statement: number) => T): T {
    const {capi} = this.sqlite;
    let result: {value: T} | null = null;
    this.each(sql, (statement, isLast) => {
      if (!isLast()) {
        throw new SqliteFailure('invalid-input', 'The SQL holds more than one statement.');
      }
      const expected = capi.sqlite3_bind_parameter_count(statement);
      if (expected !== parameters.length) {
        throw new SqliteFailure(
          'invalid-input',
          `${parameters.length} given, and the SQL takes ${expected}.`,
        );
      }
      parameters.forEach((parameter, index) => this.bind(statement, index + 1, parameter));
      result = {value: work(statement)};
    });
    if (result === null) {
      throw new SqliteFailure('invalid-input', 'The SQL holds no statement.');
    }
    return (result as {value: T}).value;
  }

  /** Prepares every statement of `sql` in turn for `work`, and finalizes it. */
  private each(sql: string, work: (statement: number, isLast: () => boolean) => void): void {
    const {capi, wasm} = this.sqlite;
    const bytes = encoder.encode(sql);
    const text = wasm.alloc(bytes.length + 1);
    // Two addresses of four bytes: the statement, and where the next one starts.
    const out = wasm.alloc(8);
    const tail = out + 4;
    const end = text + bytes.length;
    let position = text;
    /** `0` when only spaces and comments are left. */
    const next = (): number => {
      while (position < end) {
        this.check(capi.sqlite3_prepare_v3(this.database, position, end - position + 1, 0, out, tail));
        const start = position;
        position = wasm.peekPtr(tail) as number;
        const statement = wasm.peekPtr(out) as number;
        // SQLite stops at a zero inside the text.
        if (statement !== 0 || position === start) {
          return statement;
        }
      }
      return 0;
    };
    /** One that does not compile counts as a statement. */
    const isLast = () => {
      try {
        const another = next();
        capi.sqlite3_finalize(another);
        return another === 0;
      } catch {
        return false;
      }
    };
    try {
      wasm.heap8u().set(bytes, text);
      wasm.poke8(end, 0);
      for (let statement = next(); statement !== 0; statement = next()) {
        try {
          work(statement, isLast);
        } finally {
          capi.sqlite3_finalize(statement);
        }
      }
    } finally {
      wasm.dealloc(text);
      wasm.dealloc(out);
    }
  }

  private bind(statement: number, index: number, value: Json): void {
    const {capi} = this.sqlite;
    if (value === null) {
      this.check(capi.sqlite3_bind_null(statement, index));
    } else if (typeof value === 'boolean') {
      this.check(capi.sqlite3_bind_int64(statement, index, value ? 1n : 0n));
    } else if (typeof value === 'number') {
      const isInteger = Number.isInteger(value) && value >= -(2 ** 63) && value < 2 ** 63;
      this.check(
        isInteger
          ? capi.sqlite3_bind_int64(statement, index, BigInt(value))
          : capi.sqlite3_bind_double(statement, index, value),
      );
    } else if (typeof value === 'string') {
      this.bindBytes(statement, index, encoder.encode(value), 'text');
    } else if (Array.isArray(value)) {
      throw new SqliteFailure('invalid-input', `Parameter ${index} is a list.`);
    } else if (typeof value.base64 !== 'string') {
      throw new SqliteFailure('invalid-input', `Parameter ${index} is an object without \`base64\`.`);
    } else {
      this.bindBytes(statement, index, bytesOf(value.base64, index), 'blob');
    }
  }

  private bindBytes(statement: number, index: number, bytes: Uint8Array, type: 'text' | 'blob'): void {
    const {capi, wasm} = this.sqlite;
    // An empty text or blob needs an address too: SQLite stores NULL without one.
    const copy = wasm.alloc(bytes.length + 1);
    wasm.heap8u().set(bytes, copy);
    const bind = type === 'text' ? capi.sqlite3_bind_text : capi.sqlite3_bind_blob;
    this.check(bind(statement, index, copy, bytes.length, capi.SQLITE_WASM_DEALLOC));
  }

  /** Moves to the next row. `false` when there is none. */
  private step(statement: number): boolean {
    const {capi} = this.sqlite;
    const code = capi.sqlite3_step(statement);
    if (code === capi.SQLITE_ROW) {
      return true;
    }
    if (code !== capi.SQLITE_DONE) {
      this.check(code);
    }
    return false;
  }

  private value(statement: number, column: number): Json {
    const {capi, wasm} = this.sqlite;
    const bytes = (address: number) => {
      return wasm.heap8u().subarray(address, address + capi.sqlite3_column_bytes(statement, column));
    };
    switch (capi.sqlite3_column_type(statement, column)) {
      case capi.SQLITE_INTEGER: {
        const value = capi.sqlite3_column_int64(statement, column);
        return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
      }
      case capi.SQLITE_FLOAT: {
        const value = capi.sqlite3_column_double(statement, column);
        return Number.isFinite(value) ? value : null;
      }
      case capi.SQLITE_TEXT:
        // It turns the text of a UTF-16 database into UTF-8, so it comes before the length.
        return decoder.decode(bytes(wasm.exports.sqlite3_column_text(statement, column)));
      case capi.SQLITE_BLOB:
        return {base64: base64Of(bytes(wasm.exports.sqlite3_column_blob(statement, column)))};
      default:
        return null;
    }
  }

  private check(code: number): void {
    if (code === 0) {
      return;
    }
    // The low byte is the kind; the rest says which constraint.
    switch (code & 0xff) {
      case CONSTRAINT:
        throw new SqliteFailure('constraint', this.sqlite.capi.sqlite3_errmsg(this.database));
      case AUTH:
        throw new SqliteFailure('invalid-input', 'A transaction holds no BEGIN, COMMIT, END, or ROLLBACK.');
      default:
        throw new SqliteFailure('failed', this.sqlite.capi.sqlite3_errmsg(this.database));
    }
  }
}

function bytesOf(base64: string, index: number): Uint8Array {
  // `atob` also takes text without its `=`, which the other platforms refuse.
  if (base64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
    return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  }
  throw new SqliteFailure('invalid-input', `Parameter ${index} is not valid base64.`);
}

function base64Of(bytes: Uint8Array): string {
  let text = '';
  // A call takes only so many arguments.
  for (let start = 0; start < bytes.length; start += 8192) {
    text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(text);
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const members = (storage: Storage): Members => ({
  run: async (name, sql, parameters) => (await storage.database(name)).run(sql, parameters),
  query: async (name, sql, parameters) => (await storage.database(name)).query(sql, parameters),
  transaction: async (name, statements) => (await storage.database(name)).transaction(statements),
  migrate: async (name, steps) => (await storage.database(name)).migrate(steps),
  close: async (name) => storage.close(name),
  remove: (name) => storage.remove(name),
  databases: () => storage.list(),
  importBytes: (name, bytes, replaces) => storage.importBytes(name, bytes, replaces),
  exportBytes: (name) => storage.exportBytes(name),
});

/** Runs the calls one at a time, in order. */
function serve(setup: Setup): void {
  let waiting = 0;
  let turn: Promise<void> = Promise.resolve();
  const storage = new Storage(setup, () => waiting === 0);
  const run = members(storage);
  addEventListener('message', ({data: {id, member, args}}: MessageEvent<Call>) => {
    waiting++;
    turn = turn.then(async () => {
      let answer: Answer;
      try {
        const call = run[member] as (...args: unknown[]) => Promise<unknown>;
        answer = {id, value: await call(...args)};
      } catch (error) {
        const code = error instanceof SqliteFailure ? error.code : 'failed';
        answer = {id, failure: {code, message: reasonOf(error)}};
      }
      postMessage(answer);
      waiting--;
      storage.handOver();
    });
  });
}

addEventListener('message', ({data}: MessageEvent<Setup>) => serve(data), {once: true});
