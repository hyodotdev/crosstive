// The files Rust modules see on the web: in memory, stored in IndexedDB.

/** One file. A handle points at the file, so it keeps working after a rename. */
export interface FileNode {
  data: Uint8Array;
  size: number;
  readonly ino: number;
}

/** Guest directory whose files persist. `cacheDir` is not stored. */
export const DATA_DIR = '/data/crosstive';
export const CACHE_DIR = '/cache/crosstive';

const STORE = 'files';

/**
 * Every module on the page shares one `Files`. One tab at a time holds an
 * app's files: the one opened last. A tab that lost them loads again when the
 * user comes back to it. In a browser that stores no files they last as long
 * as the page.
 */
export class Files {
  readonly nodes = new Map<string, FileNode>();
  readonly dirs = new Set<string>(['/']);
  private db: IDBDatabase | null = null;
  private nextIno = 1;
  private readonly dirty = new Set<string>();
  private readonly deleted = new Set<string>();
  private scheduled = false;
  private stored: Promise<void> = Promise.resolve();

  constructor(private readonly name: string) {
    this.mkdirs(DATA_DIR);
    this.mkdirs(CACHE_DIR);
  }

  /** Takes the files from the tab that has them, and loads them. */
  async open(): Promise<void> {
    try {
      await take(`crosstive:${this.name}`, () => this.handOver());
      await this.read();
    } catch (error) {
      console.warn(`This browser does not keep the app's files: ${String(error)}`);
      return;
    }
    addEventListener('pagehide', () => void this.flush());
    void navigator.storage?.persist?.();
  }

  /** Stores what is left and stops storing: another tab has the files now. */
  private async handOver(): Promise<void> {
    await this.flush();
    this.db?.close();
    this.db = null;
    const loadAgain = () => {
      if (document.visibilityState === 'visible') {
        location.reload();
      }
    };
    addEventListener('focus', loadAgain);
    document.addEventListener('visibilitychange', loadAgain);
  }

  private async read(): Promise<void> {
    const opening = indexedDB.open(`crosstive:${this.name}`, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    this.db = await request(opening);
    const store = this.db.transaction(STORE).objectStore(STORE);
    const [paths, contents] = await Promise.all([
      request(store.getAllKeys()),
      request(store.getAll()),
    ]);
    paths.forEach((path, index) => {
      const data = new Uint8Array(contents[index] as ArrayBuffer);
      this.nodes.set(String(path), {data, size: data.length, ino: this.nextIno++});
      this.mkdirs(parent(String(path)));
    });
  }

  create(path: string): FileNode {
    const node = {data: new Uint8Array(0), size: 0, ino: this.nextIno++};
    this.nodes.set(path, node);
    this.changed(node);
    return node;
  }

  mkdirs(path: string): void {
    while (path !== '/' && !this.dirs.has(path)) {
      this.dirs.add(path);
      path = parent(path);
    }
  }

  /** Marks every path of `node` for storing after the current task. */
  changed(node: FileNode): void {
    for (const [path, candidate] of this.nodes) {
      if (candidate === node && persists(path)) {
        this.dirty.add(path);
        this.deleted.delete(path);
      }
    }
    this.schedule();
  }

  removed(path: string): void {
    if (persists(path)) {
      this.dirty.delete(path);
      this.deleted.add(path);
      this.schedule();
    }
  }

  private schedule(): void {
    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => {
        this.scheduled = false;
        void this.flush();
      });
    }
  }

  /** Stores every changed file; resolves once IndexedDB has committed it. */
  flush(): Promise<void> {
    if (this.db === null || (this.dirty.size === 0 && this.deleted.size === 0)) {
      return this.stored;
    }
    const transaction = this.db.transaction(STORE, 'readwrite');
    const store = transaction.objectStore(STORE);
    for (const path of this.dirty) {
      const node = this.nodes.get(path);
      if (node !== undefined) {
        store.put(node.data.slice(0, node.size).buffer, path);
      }
    }
    for (const path of this.deleted) {
      store.delete(path);
    }
    this.dirty.clear();
    this.deleted.clear();
    this.stored = new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    return this.stored;
  }
}

export function parent(path: string): string {
  const index = path.lastIndexOf('/');
  return index <= 0 ? '/' : path.slice(0, index);
}

function persists(path: string): boolean {
  return path === DATA_DIR || path.startsWith(`${DATA_DIR}/`);
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** How long a tab gets to store its files before another takes them anyway. */
const HAND_OVER_MS = 2000;

/**
 * Resolves once this tab holds the Web Lock `name`, for the page's lifetime or
 * until another tab asks for it; `handOver` then runs before that tab gets it.
 */
async function take(name: string, handOver: () => Promise<void>): Promise<void> {
  if (navigator.locks === undefined) {
    return;
  }
  let release = () => {};
  const hold = (options: LockOptions) =>
    new Promise<void>((resolve, reject) => {
      let held = false;
      navigator.locks
        .request(name, options, () => {
          held = true;
          resolve();
          return new Promise<void>((done) => {
            release = done;
          });
        })
        // A lock that was held and then fails was taken without an answer.
        .catch((error) => (held ? handOver() : reject(error)));
    });
  const tabs = new BroadcastChannel(name);
  tabs.postMessage('take');
  try {
    await hold({signal: AbortSignal.timeout(HAND_OVER_MS)});
  } catch {
    await hold({steal: true});
  }
  tabs.onmessage = async () => {
    tabs.close();
    await handOver();
    release();
  };
}
