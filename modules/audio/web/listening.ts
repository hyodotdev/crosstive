import type {HeardSound, ListeningInterruption, ListeningOptions} from '../src';
import {closeMicrophone, error, levelOf, listeners, openMicrophone, watchMicrophone} from './shared';

/** Runs on the audio thread: hands on a tenth of a second at a time, at the rate that was asked for. */
const WORKLET = `
registerProcessor('crosstive-listener', class extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super();
    this.step = sampleRate / processorOptions.rate;
    this.out = new Float32Array(processorOptions.rate / 10);
    this.count = 0;
    this.sum = 0;
    this.weight = 0;
  }
  process([[channel]]) {
    // Each sample is the mean of those it covers. A higher rate repeats them.
    for (const sample of channel ?? []) {
      let left = 1;
      while (left > 0) {
        const part = Math.min(left, this.step - this.weight);
        this.sum += sample * part;
        this.weight += part;
        left -= part;
        if (this.step - this.weight < 1e-9) {
          this.out[this.count++] = this.sum / this.step;
          this.sum = 0;
          this.weight = 0;
          if (this.count === this.out.length) {
            this.port.postMessage(this.out);
            this.count = 0;
          }
        }
      }
    }
    return true;
  }
});`;

const heard = listeners<HeardSound>();
const interruptions = listeners<ListeningInterruption>();

export const onHeard = heard.add;
export const onListeningInterrupted = interruptions.add;

let listening: {stream: MediaStream; context: AudioContext} | null = null;
let starting: Promise<void> | null = null;

export async function startListening(options?: ListeningOptions | null): Promise<void> {
  if (listening !== null || starting !== null) {
    throw error('busy');
  }
  const rate = options?.sampleRate ?? 16_000;
  if (!(rate >= 8_000 && rate <= 48_000)) {
    throw error('invalid-input', {message: '`sampleRate` must be from 8000 to 48000.'});
  }
  starting = open(rate, options?.microphone);
  try {
    await starting;
  } finally {
    starting = null;
  }
}

async function open(rate: number, microphone?: string | null): Promise<void> {
  const stream = await openMicrophone(microphone);
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const node = await worklet(context, rate);
    const session = {stream, context};
    node.port.onmessage = ({data}: MessageEvent<Float32Array>) => {
      if (listening === session) {
        heard.emit({samples: pcm(data), sampleRate: rate, level: levelOf(data)});
      }
    };
    context.createMediaStreamSource(stream).connect(node);
    listening = session;
    watchMicrophone(stream, (message) => {
      if (listening === session) {
        void stopListening();
        interruptions.emit({message});
      }
    });
  } catch (thrown) {
    closeMicrophone(stream);
    await context?.close();
    throw error('failed', {message: String(thrown)});
  }
}

async function worklet(context: AudioContext, rate: number): Promise<AudioWorkletNode> {
  const url = URL.createObjectURL(new Blob([WORKLET], {type: 'text/javascript'}));
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  return new AudioWorkletNode(context, 'crosstive-listener', {
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: 'explicit',
    processorOptions: {rate},
  });
}

/** Signed 16-bit samples, low byte first. */
function pcm(samples: Float32Array): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((sample, index) => {
    view.setInt16(index * 2, Math.max(-1, Math.min(1, sample)) * 32_767, true);
  });
  return view.buffer;
}

export async function stopListening(): Promise<void> {
  // A call made while listening starts waits for it, as on a phone. Its failure is not this one's.
  await starting?.catch(() => {});
  const session = listening;
  if (session !== null) {
    listening = null;
    closeMicrophone(session.stream);
    await session.context.close();
  }
}
