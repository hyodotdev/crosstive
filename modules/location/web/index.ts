// The Location module on the web: the Geolocation API. `address` does not run here.

import {moduleError} from 'crosstive/src/web';

import type {LocationAccess, Position} from '../src';

/** As long as Android may take indoors. */
const TIMEOUT_MS = 30_000;

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Location', 'LocationError', code, fields);

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {timeout: TIMEOUT_MS}),
  );
}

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

export async function current(): Promise<Position> {
  if (!(await servicesEnabled())) {
    throw error('unavailable');
  }
  try {
    const {latitude, longitude, accuracy} = (await locate()).coords;
    return {latitude, longitude, accuracy};
  } catch (thrown) {
    throw error(refused(thrown) ? 'permission-denied' : 'unavailable');
  }
}
