// The Location module on the web: the Geolocation API. `address` and `find` do not run here.

import {moduleError} from 'crosstive/src/web';

import type {
  CurrentOptions,
  LocationAccess,
  LocationLoss,
  Position,
  WatchOptions,
} from '../src';

/** As long as Android may take indoors. */
const TIMEOUT_MS = 30_000;

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Location', 'LocationError', code, fields);

function locate(options: PositionOptions = {}): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {timeout: TIMEOUT_MS, ...options}),
  );
}

const position = ({coords, timestamp}: GeolocationPosition): Position => ({
  latitude: coords.latitude,
  longitude: coords.longitude,
  accuracy: coords.accuracy,
  altitude: coords.altitude,
  speed: coords.speed,
  // A device that stands still has no direction, which browsers write as NaN.
  course: Number.isNaN(coords.heading) ? null : coords.heading,
  time: timestamp,
});

const refused = (thrown: unknown) =>
  (thrown as GeolocationPositionError).code === GeolocationPositionError.PERMISSION_DENIED;

export async function requestPermission(): Promise<LocationAccess> {
  if (!(await servicesEnabled())) {
    return 'denied';
  }
  const {state} = await navigator.permissions.query({name: 'geolocation'});
  if (state !== 'prompt') {
    return state;
  }
  // The browser asks only when the page wants the position.
  return locate().then(
    () => 'granted',
    (thrown) => (refused(thrown) ? 'denied' : 'granted'),
  );
}

export async function servicesEnabled(): Promise<boolean> {
  return isSecureContext && 'geolocation' in navigator;
}

export async function permission(): Promise<LocationAccess> {
  if (!(await servicesEnabled())) return 'denied';
  const {state} = await navigator.permissions.query({name: 'geolocation'});
  return state === 'prompt' ? 'not-asked' : state;
}

/** Browsers do not tell whether the user chose an approximate position. */
export async function precise(): Promise<boolean> {
  return (await permission()) === 'granted';
}

export async function current(options: CurrentOptions | null): Promise<Position> {
  return locateOnce({enableHighAccuracy: options?.accuracy === 'high'});
}

let newest: Position | null = null;

export async function lastKnown(): Promise<Position | null> {
  if ((await permission()) !== 'granted') throw error('permission-denied');
  return newest;
}

async function locateOnce(options: PositionOptions): Promise<Position> {
  if (!(await servicesEnabled())) {
    throw error('unavailable');
  }
  try {
    newest = position(await locate(options));
    return newest;
  } catch (thrown) {
    throw error(refused(thrown) ? 'permission-denied' : 'unavailable');
  }
}

const movedListeners = new Set<(position: Position) => void>();
const lostListeners = new Set<(loss: LocationLoss) => void>();
let watching: number | null = null;

export async function watch(options: WatchOptions | null): Promise<void> {
  // The browser asks, and reports a refusal, only for a position.
  if ((await permission()) !== 'granted') throw error('permission-denied');
  unwatch();
  const distance = options?.distance ?? 0;
  let last: Position | null = null;
  watching = navigator.geolocation.watchPosition(
    (answer) => {
      const found = position(answer);
      newest = found;
      if (last !== null && metersBetween(last, found) < distance) return;
      last = found;
      movedListeners.forEach((listener) => listener(found));
    },
    (thrown) => {
      // The browser keeps trying after a timeout.
      if (thrown.code === thrown.TIMEOUT) return;
      unwatch();
      const reason = refused(thrown) ? 'permission-denied' : 'unavailable';
      lostListeners.forEach((listener) => listener({reason, message: thrown.message}));
    },
    {enableHighAccuracy: options?.accuracy === 'high'},
  );
}

export function unwatch(): void {
  if (watching !== null) navigator.geolocation.clearWatch(watching);
  watching = null;
}

export function onMoved(listener: (position: Position) => void): {remove(): void} {
  movedListeners.add(listener);
  return {remove: () => void movedListeners.delete(listener)};
}

export function onLost(listener: (loss: LocationLoss) => void): {remove(): void} {
  lostListeners.add(listener);
  return {remove: () => void lostListeners.delete(listener)};
}

function metersBetween(from: Position, to: Position): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const x = radians(to.longitude - from.longitude) * Math.cos(radians((from.latitude + to.latitude) / 2));
  return Math.hypot(x, radians(to.latitude - from.latitude)) * 6_371_000;
}
