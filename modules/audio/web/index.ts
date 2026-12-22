// The Audio module on the web: MediaRecorder records, an audio element plays.

import {moduleError} from 'crosstive/src/web';

import type {
  MicrophoneAccess,
  PlaybackFailure,
  PlaybackStatus,
  Recording,
  RecordingInterruption,
  RecordingProgress,
  Sound,
} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Audio', 'AudioError', code, fields);

/** Listeners of one event. */
function listeners<T>() {
  const set = new Set<(event: T) => void>();
  return {
    emit: (event: T) => set.forEach((listener) => listener(event)),
    add(listener: (event: T) => void): {remove(): void} {
      set.add(listener);
      return {remove: () => void set.delete(listener)};
    },
  };
}

const progress = listeners<RecordingProgress>();
const interruptions = listeners<RecordingInterruption>();
const playback = listeners<PlaybackStatus>();
const failures = listeners<PlaybackFailure>();

interface Recorder {
  recorder: MediaRecorder;
  stream: MediaStream;
  context: AudioContext;
  chunks: Blob[];
  /** Resolves once `chunks` holds the whole recording. */
  stopped: Promise<unknown>;
  started: number;
  ticker: ReturnType<typeof setInterval>;
  /** Set once the recording ended, by `stopRecording` or an interruption. */
  result?: Promise<Recording>;
}

let recording: Recorder | null = null;
/** Recordings know their length; the browser reports none for them. */
const recordedDurations = new Map<string, number>();

async function microphone(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({audio: true});
  } catch (thrown) {
    if (thrown instanceof DOMException && thrown.name === 'NotAllowedError') {
      return null;
    }
    throw error('failed', {message: String(thrown)});
  }
}

export async function requestRecordingPermission(): Promise<MicrophoneAccess> {
  const stream = await microphone();
  stream?.getTracks().forEach((track) => track.stop());
  return stream === null ? 'denied' : 'granted';
}

export async function startRecording(): Promise<void> {
  if (recording !== null) {
    throw error('busy');
  }
  const stream = await microphone();
  if (stream === null) {
    throw error('permission-denied');
  }
  if (recording !== null) {
    stream.getTracks().forEach((track) => track.stop());
    throw error('busy');
  }
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve;
  });
  recorder.start();
  const started = performance.now();
  const ticker = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) {
      sum += sample * sample;
    }
    const level = Math.min(1, Math.sqrt(sum / samples.length) * Math.SQRT2);
    progress.emit({duration: (performance.now() - started) / 1000, level});
  }, 100);
  const current: Recorder = {
    recorder,
    stream,
    context,
    chunks,
    stopped,
    started,
    ticker,
  };
  recording = current;
  recorder.onerror = () => interrupt(current, 'The recorder failed.');
  for (const track of stream.getAudioTracks()) {
    track.onended = () => interrupt(current, 'The microphone was disconnected.');
    track.onmute = () => interrupt(current, 'A call or another app took the microphone.');
  }
}

/** Ends the recording and keeps its file for `stopRecording`. */
async function interrupt(current: Recorder, message: string): Promise<void> {
  if (current.result !== undefined) {
    return;
  }
  const {duration} = await finish(current);
  interruptions.emit({duration, message});
}

function finish(current: Recorder): Promise<Recording> {
  current.result ??= close(current);
  return current.result;
}

async function close(current: Recorder): Promise<Recording> {
  clearInterval(current.ticker);
  const duration = (performance.now() - current.started) / 1000;
  // A microphone that was unplugged has stopped the recorder already.
  if (current.recorder.state !== 'inactive') {
    current.recorder.stop();
  }
  await current.stopped;
  current.stream.getTracks().forEach((track) => track.stop());
  await current.context.close();
  const blob = new Blob(current.chunks, {type: current.recorder.mimeType});
  const uri = URL.createObjectURL(blob);
  recordedDurations.set(uri, duration);
  return {uri, duration};
}

export async function stopRecording(): Promise<Recording> {
  const current = recording;
  if (current === null) {
    throw error('not-recording');
  }
  recording = null;
  return finish(current);
}

export function onRecordingProgress(listener: (event: RecordingProgress) => void): {
  remove(): void;
} {
  return progress.add(listener);
}

export function onRecordingInterrupted(listener: (event: RecordingInterruption) => void): {
  remove(): void;
} {
  return interruptions.add(listener);
}

interface Entry {
  audio: HTMLAudioElement;
  duration: number;
}

const sounds = new Map<number, Entry>();
let nextSound = 1;

function statusOf(sound: number, entry: Entry): PlaybackStatus {
  const finished = entry.audio.ended;
  return {
    sound,
    position: finished ? entry.duration : entry.audio.currentTime,
    duration: entry.duration,
    playing: !entry.audio.paused && !finished && entry.audio.error === null,
    finished,
  };
}

function find(sound: number): Entry {
  const entry = sounds.get(sound);
  if (entry === undefined) {
    throw error('not-loaded');
  }
  return entry;
}

/** A sound that failed has to be loaded again. */
function findPlayable(sound: number): Entry {
  const entry = find(sound);
  if (entry.audio.error !== null) {
    throw error('failed', {message: failureOf(entry.audio)});
  }
  return entry;
}

function failureOf(audio: HTMLAudioElement): string {
  return audio.error?.message || 'The browser cannot play the sound.';
}

export async function load(uri: string): Promise<Sound> {
  const audio = new Audio();
  audio.preload = 'auto';
  const opened = new Promise<void>((resolve, reject) => {
    audio.onloadedmetadata = () => resolve();
    audio.onerror = () =>
      reject(
        error('cannot-load', {
          message: audio.error?.message || `${uri} cannot be played.`,
        }),
      );
  });
  audio.src = uri;
  await opened;
  const duration = Number.isFinite(audio.duration)
    ? audio.duration
    : (recordedDurations.get(uri) ?? 0);
  const sound = nextSound++;
  const entry = {audio, duration};
  sounds.set(sound, entry);
  const changed = () => playback.emit(statusOf(sound, entry));
  for (const name of ['play', 'pause', 'timeupdate']) {
    // Both `pause` and `timeupdate` also fire at the end; `ended` reports it once.
    audio.addEventListener(name, () => {
      if (!audio.ended) {
        changed();
      }
    });
  }
  audio.addEventListener('ended', changed);
  audio.onerror = () => {
    changed();
    failures.emit({sound, message: failureOf(audio)});
  };
  return {id: sound, duration};
}

export function play(sound: number): void {
  const {audio} = findPlayable(sound);
  if (audio.ended) {
    audio.currentTime = 0;
  }
  audio.play().catch((thrown: unknown) => {
    audio.dispatchEvent(new Event('pause'));
    // The browser wants a tap first. A broken sound reports through `onerror`.
    if (thrown instanceof DOMException && thrown.name === 'NotAllowedError') {
      failures.emit({sound, message: thrown.message});
    }
  });
}

export function pause(sound: number): void {
  find(sound).audio.pause();
}

export function seek(sound: number, seconds: number): void {
  findPlayable(sound).audio.currentTime = Number.isFinite(seconds) ? Math.max(seconds, 0) : 0;
}

export function status(sound: number): PlaybackStatus {
  return statusOf(sound, find(sound));
}

export function unload(sound: number): void {
  const entry = sounds.get(sound);
  if (entry === undefined) {
    return;
  }
  sounds.delete(sound);
  entry.audio.onerror = null;
  entry.audio.pause();
  entry.audio.removeAttribute('src');
}

export function onPlaybackChanged(listener: (event: PlaybackStatus) => void): {
  remove(): void;
} {
  return playback.add(listener);
}

export function onPlaybackFailed(listener: (event: PlaybackFailure) => void): {
  remove(): void;
} {
  return failures.add(listener);
}
