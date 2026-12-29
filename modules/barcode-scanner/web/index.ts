// The BarcodeScanner module on the web, in browsers that have `BarcodeDetector`.

import {moduleError} from 'crosstive/src/web';

import type {Barcode, BarcodeFormat, CameraPermission} from '../src';
import {finder, supported} from './detector';

export {BarcodeScannerView} from './view';

/** The question on the screen. A call made meanwhile waits for its answer. */
let question: Promise<CameraPermission> | null = null;

const fail = (code: 'unreadable' | 'unavailable' | 'busy' | 'failed', fields?: {message: string}): Error =>
  moduleError('BarcodeScanner', 'BarcodeScannerError', code, fields);

export async function isAvailable(): Promise<boolean> {
  // A page that is not served over HTTPS has no `mediaDevices`.
  if (navigator.mediaDevices === undefined || (await supported()).length === 0) {
    return false;
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.some((device) => device.kind === 'videoinput');
}

export async function requestPermission(): Promise<CameraPermission> {
  if (!(await isAvailable())) {
    throw fail('unavailable');
  }
  if (question === null && document.visibilityState !== 'visible') {
    throw fail('busy');
  }
  question ??= ask().finally(() => (question = null));
  return question;
}

export async function permission(): Promise<CameraPermission> {
  try {
    const {state} = await navigator.permissions.query({name: 'camera'});
    return state === 'prompt' ? 'not-asked' : state;
  } catch {
    // This browser does not know the name.
    return 'not-asked';
  }
}

async function ask(): Promise<CameraPermission> {
  try {
    // The browser asks only when a page opens the camera.
    const stream = await navigator.mediaDevices.getUserMedia({video: true});
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      return 'denied';
    }
    if (error instanceof DOMException && error.name === 'NotReadableError') {
      // The page may use the camera, and another app has it now.
      return 'granted';
    }
    throw fail('failed', {message: String(error)});
  }
}

export async function read(uri: string, formats: BarcodeFormat[] | null): Promise<Barcode[]> {
  const find = await finder(formats ?? []);
  if (find === null) {
    throw fail('unavailable');
  }
  let picture: OffscreenCanvas;
  try {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`The server answered ${response.status}.`);
    }
    picture = await upright(await response.blob());
  } catch {
    throw fail('unreadable');
  }
  try {
    return await find(picture);
  } catch (error) {
    throw fail('failed', {message: String(error)});
  }
}

/** Draws the picture: Chrome's detector ignores the turn a photo's EXIF asks for. */
async function upright(blob: Blob): Promise<OffscreenCanvas> {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}
