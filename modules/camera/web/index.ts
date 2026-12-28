// The Camera module on the web, with the browser's media devices.

import {moduleError} from 'crosstive/src/web';

import type {
  CameraAccess,
  CameraDevice,
  CameraErrorCode,
  Photo,
  PhotoOptions,
  Recording,
  RecordOptions,
} from '../src';
import {running} from './view';

export {CameraView} from './view';

type Kind = 'camera' | 'microphone';

/** The questions on the screen. A call made meanwhile waits for its answer. */
const questions: Partial<Record<Kind, Promise<CameraAccess>>> = {};

let recorder: MediaRecorder | null = null;
/** How often the app called `stopRecording`, so that a `record` that still waits sees it. */
let stops = 0;
let takesPhoto = false;

const fail = (code: CameraErrorCode, fields?: {message: string}): Error =>
  moduleError('Camera', 'CameraError', code, fields);

export async function cameras(): Promise<CameraDevice[]> {
  const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return (
    devices
      // Without a permission the browser hides what the cameras are.
      .filter((device) => device.kind === 'videoinput' && device.deviceId !== '')
      .map((device) => {
        const {facingMode = []} = (device as InputDeviceInfo).getCapabilities?.() ?? {};
        // A computer does not tell, and its camera looks at the user.
        return {id: device.deviceId, name: device.label, side: facingMode.includes('environment') ? 'back' : 'front'};
      })
  );
}

export const requestPermission = (): Promise<CameraAccess> => request('camera');
export const permission = (): Promise<CameraAccess> => accessTo('camera');
export const requestMicrophonePermission = (): Promise<CameraAccess> => request('microphone');
export const microphonePermission = (): Promise<CameraAccess> => accessTo('microphone');

async function accessTo(name: Kind): Promise<CameraAccess> {
  try {
    const {state} = await navigator.permissions.query({name});
    return state === 'prompt' ? 'not-asked' : state;
  } catch {
    // This browser does not know the name.
    return 'not-asked';
  }
}

async function request(kind: Kind): Promise<CameraAccess> {
  if (questions[kind] === undefined && document.visibilityState !== 'visible') {
    throw fail('busy');
  }
  questions[kind] ??= ask(kind).finally(() => delete questions[kind]);
  return questions[kind];
}

async function ask(kind: Kind): Promise<CameraAccess> {
  if (navigator.mediaDevices === undefined) {
    throw fail('failed', {message: 'The browser lets only a page served over HTTPS use the camera.'});
  }
  try {
    // The browser asks only when a page opens the device.
    const stream = await navigator.mediaDevices.getUserMedia(kind === 'camera' ? {video: true} : {audio: true});
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError') return 'denied';
    // The page may use the device, and another app has it now.
    if (name === 'NotReadableError') return 'granted';
    throw fail('failed', {message: String(error)});
  }
}

export async function takePhoto(_options: PhotoOptions | null): Promise<Photo> {
  const camera = running();
  if (camera === null) throw fail('not-running');
  if (takesPhoto) throw fail('busy');
  takesPhoto = true;
  try {
    const {videoWidth: width, videoHeight: height} = camera.element;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context === null) throw fail('failed', {message: 'The browser has no canvas left.'});
    if (camera.mirrored()) {
      context.translate(width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(camera.element, 0, 0);
    const blob = await canvas.convertToBlob({type: 'image/jpeg', quality: camera.photoQuality()});
    return {uri: URL.createObjectURL(blob), width, height};
  } finally {
    takesPhoto = false;
  }
}

export async function record(options: RecordOptions | null): Promise<Recording> {
  const before = stops;
  const camera = running();
  if (camera === null) throw fail('not-running');
  if (!camera.records) throw fail('wrong-mode');
  if (recorder !== null) throw fail('busy');
  const tracks = [...camera.stream.getVideoTracks()];
  let sound: MediaStream | null = null;
  if (options?.muted !== true) {
    if ((await accessTo('microphone')) === 'denied') throw fail('permission-denied');
    try {
      sound = await navigator.mediaDevices.getUserMedia({audio: true});
    } catch (error) {
      const isRefused = error instanceof DOMException && error.name === 'NotAllowedError';
      // Such as a computer without a microphone.
      throw isRefused ? fail('permission-denied') : fail('failed', {message: String(error)});
    }
    tracks.push(...sound.getAudioTracks());
  }
  // The user answered a question meanwhile.
  if (running() !== camera || recorder !== null || stops !== before) {
    sound?.getTracks().forEach((track) => track.stop());
    if (stops !== before) throw fail('failed', {message: 'The recording was stopped before it began.'});
    throw fail(recorder === null ? 'not-running' : 'busy');
  }
  const type = ['video/mp4', 'video/webm'].find((each) => MediaRecorder.isTypeSupported(each));
  const active = new MediaRecorder(new MediaStream(tracks), {mimeType: type});
  recorder = active;
  camera.setRecording(true);
  try {
    return await finished(active, options);
  } finally {
    recorder = null;
    camera.onStop = null;
    camera.setRecording(false);
    sound?.getTracks().forEach((track) => track.stop());
  }

  function finished(active: MediaRecorder, limits: RecordOptions | null): Promise<Recording> {
    return new Promise((resolve, reject) => {
      const parts: Blob[] = [];
      let bytes = 0;
      // Without the time a recording was held.
      let recorded = 0;
      let since: number | null = performance.now();
      const seconds = () => (recorded + (since === null ? 0 : performance.now() - since)) / 1000;
      const end = () => {
        if (active.state !== 'inactive') active.stop();
      };
      camera!.onStop = end;
      active.onpause = () => {
        recorded = seconds() * 1000;
        since = null;
      };
      active.onresume = () => (since = performance.now());
      active.ondataavailable = ({data}) => {
        parts.push(data);
        bytes += data.size;
        // As on phones, a limit of 0 is none.
        const isOver = (value: number, limit?: number | null) => limit != null && limit > 0 && value >= limit;
        if (isOver(seconds(), limits?.maxSeconds) || isOver(bytes, limits?.maxBytes)) end();
      };
      active.onerror = (event) => reject(fail('failed', {message: String(event)}));
      active.onstop = () => {
        const uri = URL.createObjectURL(new Blob(parts, {type: active.mimeType}));
        resolve({uri, seconds: seconds()});
      };
      // Four looks a second at the limits.
      active.start(250);
    });
  }
}

export function stopRecording(): void {
  stops += 1;
  if (recorder !== null) running()?.onStop?.();
}

export function pauseRecording(): void {
  if (recorder?.state === 'recording') recorder.pause();
}

export function resumeRecording(): void {
  if (recorder?.state === 'paused') recorder.resume();
}

/** Browsers focus by themselves. */
export function focus(_x: number, _y: number): void {}
