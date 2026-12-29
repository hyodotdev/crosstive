import type {
  Microphone,
  MicrophonePermission,
  Recording,
  RecordingInterruption,
  RecordingOptions,
  RecordingProgress,
} from '../src';
import {closeMicrophone, error, levelOf, listeners, openMicrophone, watchMicrophone} from './shared';

const BITS = {voice: 32_000, standard: 96_000, high: 256_000};

const progress = listeners<RecordingProgress>();
const interruptions = listeners<RecordingInterruption>();

export const onRecordingProgressed = progress.add;
export const onRecordingInterrupted = interruptions.add;

/** Recordings know their length; the browser reports none for them. */
export const recordedDurations = new Map<string, number>();

interface Recorder {
  recorder: MediaRecorder;
  stream: MediaStream;
  context: AudioContext;
  chunks: Blob[];
  /** Resolves once `chunks` holds the whole recording. */
  stopped: Promise<unknown>;
  /** Milliseconds recorded before the last pause, and when it went on. */
  before: number;
  since: number | null;
  ticker: ReturnType<typeof setInterval>;
  /** Set once the recording ended, by `stopRecording` or an interruption. */
  result?: Promise<Recording>;
}

let current: Recorder | null = null;
let starting: Promise<void> | null = null;

export async function requestPermission(): Promise<MicrophonePermission> {
  try {
    closeMicrophone(await openMicrophone());
    return 'granted';
  } catch (thrown) {
    if ((thrown as {code?: string}).code === 'permission-denied') {
      return 'denied';
    }
    throw thrown;
  }
}

export async function permission(): Promise<MicrophonePermission> {
  try {
    const {state} = await navigator.permissions.query({name: 'microphone'});
    return state === 'prompt' ? 'not-asked' : state;
  } catch {
    // A browser that does not tell asks when the app records.
    return 'not-asked';
  }
}

export async function microphones(): Promise<Microphone[]> {
  const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return devices
    .filter(({kind, deviceId}) => kind === 'audioinput' && deviceId !== '')
    .map(({deviceId, label}) => ({id: deviceId, name: label}));
}

export async function startRecording(options?: RecordingOptions | null): Promise<void> {
  if (current !== null || starting !== null) {
    throw error('busy');
  }
  starting = open(options);
  try {
    await starting;
  } finally {
    starting = null;
  }
}

async function open(options?: RecordingOptions | null): Promise<void> {
  const stream = await openMicrophone(options?.microphone);
  try {
    current = record(stream, options);
  } catch (thrown) {
    closeMicrophone(stream);
    throw error('failed', {message: String(thrown)});
  }
}

function record(stream: MediaStream, options?: RecordingOptions | null): Recorder {
  const recorder = new MediaRecorder(stream, {
    audioBitsPerSecond: BITS[options?.quality ?? 'standard'],
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve;
  });
  recorder.start();
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const ticker = setInterval(() => {
    if (recording.since === null) {
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    const durationMs = durationOf(recording);
    progress.emit({durationMs, level: levelOf(samples)});
    if (options?.maxDurationMs != null && durationMs >= options.maxDurationMs) {
      void interrupt(recording, 'The recording reached its longest duration.');
    }
  }, 100);
  const recording: Recorder = {
    recorder,
    stream,
    context,
    chunks,
    stopped,
    before: 0,
    since: performance.now(),
    ticker,
  };
  recorder.onerror = () => void interrupt(recording, 'The recorder failed.');
  watchMicrophone(stream, (message) => void interrupt(recording, message));
  return recording;
}

/** In milliseconds. */
function durationOf({before, since}: Recorder): number {
  return before + (since === null ? 0 : performance.now() - since);
}

/** A call made while the recording starts waits for it, as on a phone. Its failure is not theirs. */
const started = async (): Promise<void> => starting?.catch(() => {});

function running(): Recorder {
  if (current === null) {
    throw error('not-recording');
  }
  return current;
}

export async function pauseRecording(): Promise<void> {
  await started();
  const recording = running();
  if (recording.recorder.state === 'recording') {
    recording.recorder.pause();
    recording.before = durationOf(recording);
    recording.since = null;
  }
}

export async function resumeRecording(): Promise<void> {
  await started();
  const recording = running();
  if (recording.recorder.state === 'paused') {
    recording.recorder.resume();
    recording.since = performance.now();
  }
}

/** Ends the recording and keeps its file for `stopRecording`. */
async function interrupt(recording: Recorder, message: string): Promise<void> {
  if (recording.result === undefined) {
    const {durationMs} = await finish(recording);
    interruptions.emit({durationMs, message});
  }
}

function finish(recording: Recorder): Promise<Recording> {
  recording.result ??= close(recording);
  return recording.result;
}

async function close(recording: Recorder): Promise<Recording> {
  clearInterval(recording.ticker);
  const durationMs = durationOf(recording);
  // A microphone that was unplugged has stopped the recorder already.
  if (recording.recorder.state !== 'inactive') {
    recording.recorder.stop();
  }
  await recording.stopped;
  closeMicrophone(recording.stream);
  await recording.context.close();
  const blob = new Blob(recording.chunks, {type: recording.recorder.mimeType});
  const uri = URL.createObjectURL(blob);
  recordedDurations.set(uri, durationMs);
  return {uri, durationMs};
}

export async function stopRecording(): Promise<Recording> {
  await started();
  const recording = running();
  current = null;
  return finish(recording);
}
