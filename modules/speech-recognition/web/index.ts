// The SpeechRecognition module on the web: the browser's Web Speech API.

import {moduleError} from 'crosstive/src/web';

import type {ListenOptions, SpeechRecognitionPermission} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('SpeechRecognition', 'SpeechRecognitionError', code, fields);

interface Result {
  readonly isFinal: boolean;
  readonly [index: number]: {readonly transcript: string};
}

/** What the module uses of the browser's recognizer, which TypeScript has no types for. */
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((event: {readonly results: ArrayLike<Result>}) => void) | null;
  onerror: ((event: {readonly error: string; readonly message: string}) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognizerClass = new () => Recognizer;

function recognizerClass(): RecognizerClass | undefined {
  // A browser gives a page without HTTPS no microphone.
  if (navigator.mediaDevices === undefined) return undefined;
  const scope = globalThis as {
    SpeechRecognition?: RecognizerClass;
    webkitSpeechRecognition?: RecognizerClass;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

/** Safari opens no microphone for a page that chose another type of sound, as Audio's `setMode` does. */
async function withMicrophone<T>(work: () => Promise<T>): Promise<T> {
  const {audioSession} = navigator as {audioSession?: {type: string}};
  if (audioSession === undefined) return work();
  const {type} = audioSession;
  audioSession.type = 'play-and-record';
  try {
    return await work();
  } finally {
    // Audio may have chosen another type meanwhile.
    if (audioSession.type === 'play-and-record') audioSession.type = type;
  }
}

const heardListeners = new Set<(text: string) => void>();
let current: Recognizer | null = null;

export async function isAvailable(): Promise<boolean> {
  return recognizerClass() !== undefined;
}

/** Browsers do not tell. */
export async function languages(): Promise<string[]> {
  return [];
}

export async function permission(): Promise<SpeechRecognitionPermission> {
  try {
    const {state} = await navigator.permissions.query({name: 'microphone'});
    return state === 'prompt' ? 'not-asked' : state;
  } catch {
    return 'not-asked';
  }
}

export async function requestPermission(): Promise<SpeechRecognitionPermission> {
  if (navigator.mediaDevices === undefined) {
    throw error('unavailable');
  }
  try {
    const stream = await withMicrophone(() => navigator.mediaDevices.getUserMedia({audio: true}));
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'NotAllowedError') return 'denied';
    if (cause instanceof DOMException && cause.name === 'NotFoundError') throw error('unavailable');
    throw error('failed', {message: String(cause)});
  }
}

export async function listen(options: ListenOptions | null): Promise<string> {
  const Recognizer = recognizerClass();
  if (Recognizer === undefined) {
    throw error('unavailable');
  }
  if (current !== null) throw error('busy');
  const recognizer = new Recognizer();
  if (options?.onDevice) {
    // A browser without this may send the sound to a server.
    if (recognizer.processLocally === undefined) throw error('unsupported-language');
    recognizer.processLocally = true;
  }
  recognizer.lang = options?.language ?? navigator.language;
  recognizer.continuous = options?.continuous ?? false;
  recognizer.interimResults = true;
  current = recognizer;
  try {
    const hear = () => new Promise<string>((resolve, reject) => {
      let text = '';
      recognizer.onresult = ({results}) => {
        const heard = Array.from(results, (result) => result[0].transcript).join('').trim();
        if (heard === text) return;
        text = heard;
        heardListeners.forEach((listener) => listener(text));
      };
      recognizer.onerror = ({error: reason, message}) => {
        // `end` follows, with what was heard.
        if (reason === 'no-speech' || reason === 'aborted') return;
        reject(failure(reason, message));
      };
      recognizer.onend = () => resolve(text);
      recognizer.start();
    });
    return await withMicrophone(hear);
  } finally {
    current = null;
  }
}

export function stop(): void {
  current?.stop();
}

export function onHeard(listener: (text: string) => void): {remove(): void} {
  heardListeners.add(listener);
  return {remove: () => void heardListeners.delete(listener)};
}

function failure(reason: string, message: string): Error {
  switch (reason) {
    case 'not-allowed':
    case 'service-not-allowed':
      return error('permission-denied');
    case 'audio-capture':
      return error('unavailable');
    case 'language-not-supported':
      return error('unsupported-language');
    case 'network':
      return error('network');
    default:
      return error('failed', {message: message || reason});
  }
}
