// The Sensors module on the web: `devicemotion` and `deviceorientation` events.

import {moduleError} from 'crosstive/src/web';

import type {Attitude, Reading, Sensor, SensorPermission} from '../src';
import {acceleration, attitude, rotation} from './convert';

/** What Safari has: a page asks before it gets the events. TypeScript's DOM types lack it. */
interface AsksPermission {
  requestPermission?: () => Promise<PermissionState>;
}

type Subscription = {remove(): void};

/** The browser's event of each sensor. The other sensors have none. */
const EVENTS: Partial<Record<Sensor, 'DeviceMotionEvent' | 'DeviceOrientationEvent'>> = {
  accelerometer: 'DeviceMotionEvent',
  'linear-acceleration': 'DeviceMotionEvent',
  gyroscope: 'DeviceMotionEvent',
  attitude: 'DeviceOrientationEvent',
};

const intervals = new Map<Sensor, number>();

/** The user's answer in Safari, which has one for every sensor and does not tell it. */
let answer: SensorPermission = 'not-asked';

const fail = (code: 'unavailable' | 'invalid-input' | 'failed', fields?: {message: string}): Error =>
  moduleError('Sensors', 'SensorsError', code, fields);

/** Every browser on iPhone and iPad runs on WebKit, whose acceleration has the opposite sign. */
const isWebKit = (): boolean => navigator.vendor.startsWith('Apple');

/** The browser's event of the sensor, or `undefined` without one. */
function eventOf(sensor: Sensor): AsksPermission | undefined {
  const name = EVENTS[sensor];
  // A page that is not served over HTTPS gets no readings.
  return name !== undefined && window.isSecureContext ? (window[name] as AsksPermission | undefined) : undefined;
}

export async function isAvailable(sensor: Sensor): Promise<boolean> {
  return eventOf(sensor) !== undefined;
}

export async function requestPermission(sensor: Sensor): Promise<SensorPermission> {
  const event = eventOf(sensor);
  if (event?.requestPermission !== undefined) {
    try {
      answer = (await event.requestPermission()) === 'granted' ? 'granted' : 'denied';
    } catch (error) {
      // Safari asks only from the user's tap.
      throw fail('failed', {message: String(error)});
    }
  }
  return permission(sensor);
}

export async function permission(sensor: Sensor): Promise<SensorPermission> {
  const event = eventOf(sensor);
  if (event === undefined) {
    throw fail('unavailable');
  }
  if (event.requestPermission !== undefined) {
    return answer;
  }
  try {
    // Chrome has one setting for every motion sensor, which is on unless the user turned it off.
    const {state} = await navigator.permissions.query({name: 'accelerometer' as PermissionName});
    return state === 'denied' ? 'denied' : 'granted';
  } catch {
    // This browser does not know the name, and does not ask.
    return 'granted';
  }
}

export function setInterval(sensor: Sensor, milliseconds: number): void {
  if (milliseconds < 10) {
    throw fail('invalid-input', {message: 'An interval is 10 milliseconds or more.'});
  }
  intervals.set(sensor, milliseconds);
}

/** Calls `read` for each event the interval lets through, until removed. */
function listen<E extends Event>(type: string, sensor: Sensor, read: (event: E, at: number) => void): Subscription {
  let last = -Infinity;
  const receive = (event: Event): void => {
    // A tenth of the interval is left for jitter.
    if (event.timeStamp - last < (intervals.get(sensor) ?? 100) * 0.9) {
      return;
    }
    last = event.timeStamp;
    read(event as E, Date.now() - (performance.now() - event.timeStamp));
  };
  window.addEventListener(type, receive);
  return {remove: () => window.removeEventListener(type, receive)};
}

// A browser without the sensor sends one event whose values are all null.

function listenToAcceleration(
  sensor: Sensor,
  field: 'acceleration' | 'accelerationIncludingGravity',
  listener: (event: Reading) => void,
): Subscription {
  return listen<DeviceMotionEvent>('devicemotion', sensor, (event, at) => {
    const {x = null, y = null, z = null} = event[field] ?? {};
    if (x !== null && y !== null && z !== null) {
      listener(acceleration(x, y, z, isWebKit(), at));
    }
  });
}

export function onAccelerationChanged(listener: (event: Reading) => void): Subscription {
  return listenToAcceleration('accelerometer', 'accelerationIncludingGravity', listener);
}

export function onLinearAccelerationChanged(listener: (event: Reading) => void): Subscription {
  return listenToAcceleration('linear-acceleration', 'acceleration', listener);
}

export function onRotationChanged(listener: (event: Reading) => void): Subscription {
  return listen<DeviceMotionEvent>('devicemotion', 'gyroscope', (event, at) => {
    const {alpha = null, beta = null, gamma = null} = event.rotationRate ?? {};
    if (alpha !== null && beta !== null && gamma !== null) {
      listener(rotation(alpha, beta, gamma, at));
    }
  });
}

export function onAttitudeChanged(listener: (event: Attitude) => void): Subscription {
  return listen<DeviceOrientationEvent>('deviceorientation', 'attitude', ({alpha, beta, gamma}, at) => {
    if (alpha !== null && beta !== null && gamma !== null) {
      listener(attitude(alpha, beta, gamma, at));
    }
  });
}
