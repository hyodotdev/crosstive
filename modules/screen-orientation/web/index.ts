// The ScreenOrientation module on the web: the Screen Orientation API, and the
// `orientation` media query in a browser without it.

import {moduleError} from 'crosstive/src/web';

import type {Orientation, OrientationChange, OrientationLock} from '../src';

const ORIENTATIONS: Readonly<Record<OrientationType, Orientation>> = {
  'portrait-primary': 'portrait',
  'portrait-secondary': 'portrait-down',
  // A phone's primary landscape is its turn by 90 degrees, with the top of the device to the left.
  'landscape-primary': 'landscape-left',
  'landscape-secondary': 'landscape-right',
};

const LOCK_TYPES: Readonly<Record<OrientationLock, OrientationLockType | null>> = {
  portrait: 'portrait-primary',
  'portrait-down': 'portrait-secondary',
  'any-portrait': 'portrait',
  'landscape-left': 'landscape-primary',
  'landscape-right': 'landscape-secondary',
  'any-landscape': 'landscape',
  // The API has no type for three ways out of four.
  'all-but-down': null,
  all: 'any',
};

/** The lock in effect; the browser drops it when the page leaves full screen. */
let held: OrientationLock | null = null;
let watchingFullscreen = false;
let queue: Promise<unknown> = Promise.resolve();

/** Runs calls one after another, so an `unlock` never overtakes the `lock` before it. */
function serially<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  return result;
}

const api = (): ScreenOrientation | undefined =>
  typeof screen === 'undefined' ? undefined : screen.orientation;

function read(): Orientation {
  const type = api()?.type;
  if (type) {
    return ORIENTATIONS[type];
  }
  if (typeof matchMedia === 'undefined') {
    return 'portrait';
  }
  return matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape-left';
}

function failure(code: 'busy' | 'unsupported' | 'failed', message?: string): Error {
  return moduleError(
    'ScreenOrientation',
    'ScreenOrientationError',
    code,
    message === undefined ? {} : {message},
  );
}

/** What `lock` asks the browser for, or why it refuses before asking. */
function target(
  lock: OrientationLock,
): {orientation: ScreenOrientation; type: OrientationLockType} | 'busy' | 'unsupported' {
  const orientation = api();
  const type = LOCK_TYPES[lock];
  if (!orientation || typeof orientation.lock !== 'function' || type === null) {
    return 'unsupported';
  }
  return document.visibilityState === 'hidden' ? 'busy' : {orientation, type};
}

/** A browser locks only a page in full screen, so `lock` and `supports` ask this first. */
function inFullScreen(): boolean {
  return document.fullscreenElement != null || matchMedia('(display-mode: fullscreen)').matches;
}

export async function orientation(): Promise<Orientation> {
  return read();
}

export function lock(lock: OrientationLock): Promise<void> {
  return serially(async () => {
    const asked = target(lock);
    if (typeof asked === 'string') {
      throw failure(asked);
    }
    if (!inFullScreen()) {
      throw failure('unsupported');
    }
    try {
      await asked.orientation.lock(asked.type);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      // A desktop browser has no lock, and a phone's locks only in full screen.
      if (name === 'NotSupportedError' || name === 'SecurityError') {
        throw failure('unsupported');
      }
      if (name === 'InvalidStateError') {
        throw failure('busy');
      }
      throw failure('failed', error instanceof Error ? error.message : String(error));
    }
    held = lock;
    if (!watchingFullscreen) {
      watchingFullscreen = true;
      document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement) {
          held = null;
        }
      });
    }
  });
}

/** The browser decides only when asked; a page in full screen is where a phone's browser locks. */
export async function supports(lock: OrientationLock): Promise<boolean> {
  if (typeof target(lock) === 'string') {
    return false;
  }
  return inFullScreen();
}

export function unlock(): Promise<void> {
  return serially(async () => {
    held = null;
    try {
      api()?.unlock();
    } catch {
      // A browser without a lock has nothing to give back.
    }
  });
}

export function currentLock(): Promise<OrientationLock | null> {
  return serially(async () => held);
}

export function onChanged(listener: (event: OrientationChange) => void): {remove(): void} {
  // The orientation now is where changes start from, not a change.
  let last = read();
  const report = (): void => {
    const now = read();
    if (now !== last) {
      last = now;
      listener({orientation: now});
    }
  };
  const orientation = api();
  const query =
    orientation || typeof matchMedia === 'undefined'
      ? undefined
      : matchMedia('(orientation: portrait)');
  orientation?.addEventListener('change', report);
  query?.addEventListener('change', report);
  return {
    remove() {
      orientation?.removeEventListener('change', report);
      query?.removeEventListener('change', report);
    },
  };
}
