// The KeepAwake module on the web: the Screen Wake Lock API.

import {moduleError} from 'crosstive/src/web';

/** In the order they were activated. */
const tags = new Set<string>();
/** The lock the page holds, or `null` after the browser released it. */
let lock: WakeLockSentinel | null = null;
let watchingVisibility = false;
let queue: Promise<unknown> = Promise.resolve();

/** Runs calls one after another, so a `deactivate` never overtakes the `activate` before it. */
function serially<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  return result;
}

/** Takes the screen lock unless the page holds it. */
async function hold(): Promise<void> {
  if (lock) {
    return;
  }
  if (!('wakeLock' in navigator)) {
    throw moduleError('KeepAwake', 'KeepAwakeError', 'unavailable');
  }
  let taken: WakeLockSentinel;
  try {
    taken = await navigator.wakeLock.request('screen');
  } catch {
    if (document.visibilityState === 'hidden') {
      throw moduleError('KeepAwake', 'KeepAwakeError', 'busy');
    }
    // A power-saving mode or a permissions policy refuses it.
    throw moduleError('KeepAwake', 'KeepAwakeError', 'unavailable');
  }
  taken.addEventListener('release', () => {
    if (lock === taken) {
      lock = null;
    }
  });
  lock = taken;
  if (!watchingVisibility) {
    watchingVisibility = true;
    // The browser releases the lock when the page is hidden; take it again when it shows.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && tags.size > 0) {
        serially(async () => {
          if (tags.size > 0) {
            await hold();
          }
        }).catch(() => undefined);
      }
    });
  }
}

export function activate(tag: string): Promise<void> {
  return serially(async () => {
    await hold();
    tags.add(tag);
  });
}

export function deactivate(tag: string): Promise<void> {
  return serially(async () => {
    if (!tags.delete(tag) || tags.size > 0 || !lock) {
      return;
    }
    const held = lock;
    lock = null;
    await held.release();
  });
}

export function activeTags(): Promise<string[]> {
  return serially(async () => [...tags]);
}
