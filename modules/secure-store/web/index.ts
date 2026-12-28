// The SecureStore module on the web: values encrypted in IndexedDB, with a key
// the browser keeps and never shows to a script.

import {moduleError, runningApp} from 'crosstive/src/web';

const KEYS = 'keys';
const SECRETS = 'secrets';
const CIPHER = 'AES-GCM';

interface Secret {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

interface Vault {
  db: IDBDatabase;
  key: CryptoKey;
}

let opened: Promise<Vault> | null = null;

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Runs `work` on the store `name`, and returns once a closed page no longer loses it. */
function write(db: IDBDatabase, name: string, work: (store: IDBObjectStore) => void) {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(name, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    work(transaction.objectStore(name));
    transaction.commit();
  });
}

async function open(): Promise<Vault> {
  if (!isSecureContext) {
    throw new Error('A browser encrypts only on a page served over HTTPS.');
  }
  const opening = indexedDB.open(`crosstive:${runningApp().storage}:secure-store`, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore(KEYS);
    opening.result.createObjectStore(SECRETS);
  };
  const db = await result(opening);
  const kept = () =>
    result<CryptoKey | undefined>(db.transaction(KEYS).objectStore(KEYS).get(CIPHER));
  let key = await kept();
  if (key === undefined) {
    const made = await crypto.subtle.generateKey({name: CIPHER, length: 256}, false, [
      'encrypt',
      'decrypt',
    ]);
    // Another tab may have stored its key meanwhile: `add` keeps the first one.
    const failure = await write(db, KEYS, (keys) => keys.add(made, CIPHER)).catch((error) => error);
    key = await kept();
    if (key === undefined) {
      throw failure;
    }
  }
  return {db, key};
}

/** The last call. `set` encrypts first, so a `remove` that did not wait for it would come too early. */
let last: Promise<unknown> = Promise.resolve();

/** Runs `work` on the open vault, after earlier calls; a failure becomes a SecureStoreError. */
function using<T>(work: (vault: Vault) => Promise<T>): Promise<T> {
  const turn = last.then(async () => {
    try {
      opened ??= open();
      return await work(await opened);
    } catch (thrown) {
      opened = null;
      throw moduleError('SecureStore', 'SecureStoreError', 'failed', {message: String(thrown)});
    }
  });
  last = turn.catch(() => {});
  return turn;
}

export function get(key: string): Promise<string | null> {
  return using(async ({db, key: cryptoKey}) => {
    const request = db.transaction(SECRETS).objectStore(SECRETS).get(key);
    const secret = (await result(request)) as Secret | undefined;
    if (secret === undefined) {
      return null;
    }
    const text = await crypto.subtle.decrypt({name: CIPHER, iv: secret.iv}, cryptoKey, secret.data);
    return new TextDecoder().decode(text);
  });
}

export function set(key: string, value: string): Promise<void> {
  return using(async ({db, key: cryptoKey}) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const text = new TextEncoder().encode(value);
    const data = await crypto.subtle.encrypt({name: CIPHER, iv}, cryptoKey, text);
    const secret: Secret = {iv, data};
    await write(db, SECRETS, (secrets) => secrets.put(secret, key));
  });
}

export function remove(key: string): Promise<void> {
  return using(({db}) => write(db, SECRETS, (secrets) => secrets.delete(key)));
}

/** expo-secure-store saves nothing on the web, so there is nothing to move. */
export const importFromExpo = get;
