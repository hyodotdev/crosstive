import {moduleError} from 'crosstive/src/web';

export const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Audio', 'AudioError', code, fields);

/** Listeners of one event. */
export function listeners<T>() {
  const set = new Set<(event: T) => void>();
  return {
    emit: (event: T) => set.forEach((listener) => listener(event)),
    add(listener: (event: T) => void): {remove(): void} {
      set.add(listener);
      return {remove: () => void set.delete(listener)};
    },
  };
}

/** What the app chose for its sounds. */
let sessionType = 'auto';
/** The microphones that are open or opening. */
let microphones = 0;

export function setSessionType(type: string): void {
  sessionType = type;
  updateSession();
}

/** Only Safari lets a page choose, and it opens no microphone for a page that chose another type. */
function updateSession(): void {
  const {audioSession} = navigator as {audioSession?: {type: string}};
  if (audioSession !== undefined) {
    audioSession.type = microphones > 0 ? 'play-and-record' : sessionType;
  }
}

function countMicrophones(change: number): void {
  microphones += change;
  updateSession();
}

/** Opens the microphone, which asks the user the first time. Each needs one `closeMicrophone`. */
export async function openMicrophone(id?: string | null): Promise<MediaStream> {
  countMicrophones(1);
  try {
    return await navigator.mediaDevices.getUserMedia({audio: id ? {deviceId: {ideal: id}} : true});
  } catch (thrown) {
    countMicrophones(-1);
    if (thrown instanceof DOMException && thrown.name === 'NotAllowedError') {
      throw error('permission-denied');
    }
    throw error('failed', {message: String(thrown)});
  }
}

export function closeMicrophone(stream: MediaStream): void {
  stream.getTracks().forEach((track) => track.stop());
  countMicrophones(-1);
}

/** Calls `lost` when the microphone is gone. */
export function watchMicrophone(stream: MediaStream, lost: (message: string) => void): void {
  for (const track of stream.getAudioTracks()) {
    track.onended = () => lost('The microphone was disconnected.');
    track.onmute = () => lost('A call or another app took the microphone.');
  }
}

/** Loudness of samples from -1 to 1, where a full-scale tone is 1. */
export function levelOf(samples: Float32Array): number {
  let power = 0;
  for (const sample of samples) {
    power += sample * sample;
  }
  return Math.min(1, Math.sqrt(power / samples.length) * Math.SQRT2);
}
