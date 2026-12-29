// The Speech module on the web: the browser's `speechSynthesis`.

import {moduleError} from 'crosstive/src/web';

import type {SpeechFailure, SpeechOptions, SpokenWord, Utterance, Voice} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Speech', 'SpeechError', code, fields);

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

const started = listeners<Utterance>();
const wordReached = listeners<SpokenWord>();
const finished = listeners<Utterance>();
const stopped = listeners<Utterance>();
const failed = listeners<SpeechFailure>();

/** The longest text the Web Speech API promises to read. */
const MAX_TEXT = 32_767;

/** How long to wait for a browser that lists its voices late. */
const VOICES_WAIT_MS = 1_000;

interface Entry {
  id: string;
  /** Held so the browser keeps reporting it: some drop events of an utterance nobody holds. */
  utterance: SpeechSynthesisUtterance;
}

/** What `speak` queued and the browser has not finished, in order. */
let queue: Entry[] = [];
let paused = false;

/** Members run in the order they were called, as on iOS and Android. */
let last: Promise<unknown> = Promise.resolve();

function inOrder<T>(work: () => T | Promise<T>): Promise<T> {
  const result = last.then(work);
  last = result.catch(() => undefined);
  return result;
}

function engine(): SpeechSynthesis | null {
  return typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined'
    ? null
    : speechSynthesis;
}

/** Checked the same way on every platform, before anything is queued. */
function check(text: string, options: SpeechOptions): void {
  if (text.trim() === '') {
    throw error('invalid-input', {message: '`text` has nothing to read.'});
  }
  if (text.length > MAX_TEXT) {
    throw error('invalid-input', {
      message: `\`text\` is longer than the ${MAX_TEXT} characters a browser reads.`,
    });
  }
  const range = (name: string, value: number | null | undefined, low: number, high: number) => {
    if (value != null && !(value >= low && value <= high)) {
      throw error('invalid-input', {
        message: `\`${name}\` must be from ${low} to ${high}, not ${value}.`,
      });
    }
  };
  range('rate', options.rate, 0.1, 4);
  range('pitch', options.pitch, 0.5, 2);
  range('volume', options.volume, 0, 1);
}

/** The browser's voices. Some list them only after `voiceschanged`, a moment after the page loads. */
async function loadVoices(synthesis: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  if (synthesis.getVoices().length > 0) {
    return synthesis.getVoices();
  }
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      synthesis.removeEventListener('voiceschanged', done);
      resolve();
    };
    const timer = setTimeout(done, VOICES_WAIT_MS);
    synthesis.addEventListener('voiceschanged', done);
  });
  return synthesis.getVoices();
}

/** The voice for a BCP 47 tag: the same tag before the same language, a local voice first. */
function forLanguage(
  voices: SpeechSynthesisVoice[],
  tag: string,
): SpeechSynthesisVoice | undefined {
  const normal = (lang: string) => lang.replace(/_/g, '-').toLowerCase();
  const wanted = normal(tag);
  const language = wanted.split('-')[0];
  const rank = (voice: SpeechSynthesisVoice) =>
    (normal(voice.lang) === wanted ? 0 : normal(voice.lang).split('-')[0] === language ? 2 : 4) +
    (voice.localService ? 0 : 1);
  return voices.filter((voice) => rank(voice) < 4).sort((a, b) => rank(a) - rank(b))[0];
}

/** Sets the voice and language the options name; the device's language unless set. */
async function useVoice(
  synthesis: SpeechSynthesis,
  utterance: SpeechSynthesisUtterance,
  options: SpeechOptions,
): Promise<void> {
  const {voice: id, language} = options;
  if (id != null) {
    const voice = (await loadVoices(synthesis)).find((each) => each.voiceURI === id);
    if (voice === undefined) {
      throw error('not-found');
    }
    utterance.voice = voice;
    utterance.lang = voice.lang;
    return;
  }
  if (language == null) {
    utterance.lang = navigator.language;
    return;
  }
  utterance.lang = language;
  const voices = await loadVoices(synthesis);
  // A browser that lists no voices may still read; it picks one for `lang`.
  if (voices.length === 0) {
    return;
  }
  const voice = forLanguage(voices, language);
  if (voice === undefined) {
    throw error('unsupported-language');
  }
  utterance.voice = voice;
}

function newId(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Pages served over plain HTTP have no randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** How many UTF-16 units the word at `start` has, for browsers that report no length. */
function wordLength(text: string, start: number): number {
  const segment = new Intl.Segmenter(undefined, {granularity: 'word'})
    .segment(text)
    .containing(start);
  return segment === undefined ? 0 : segment.index + segment.segment.length - start;
}

const NOT_ALLOWED =
  'The browser reads aloud only after the user has tapped or pressed a key on the page.';

const FAILURES: Partial<Record<SpeechSynthesisErrorCode, string>> = {
  'audio-busy': 'Another app holds the audio output.',
  'audio-hardware': 'The device has no audio output.',
  network: 'The voice needs the network, and the connection failed.',
  'synthesis-unavailable': 'The browser has no speech engine.',
  'synthesis-failed': 'The speech engine could not read the text.',
  'language-unavailable': 'The browser has no voice for the language.',
  'voice-unavailable': 'The voice is not available.',
  'text-too-long': 'The text is too long for the voice.',
  'invalid-argument': 'The browser refused the rate, pitch, or volume.',
  'not-allowed': NOT_ALLOWED,
};

function has(id: string): boolean {
  return queue.some((entry) => entry.id === id);
}

/** Removes `id`, and returns whether it was still waiting. */
function take(id: string): boolean {
  const before = queue.length;
  queue = queue.filter((entry) => entry.id !== id);
  if (queue.length === 0) {
    paused = false;
  }
  return queue.length < before;
}

/** Cancels everything the browser holds, and emits `stopped` for each in order. */
function stopAll(synthesis: SpeechSynthesis): void {
  const gone = queue;
  queue = [];
  synthesis.cancel();
  if (paused) {
    // Chrome stays paused after `cancel`, and would hold the next text.
    synthesis.resume();
    paused = false;
  }
  gone.forEach(({id}) => stopped.emit({id}));
}

export function speak(text: string, options: SpeechOptions): Promise<string> {
  return inOrder(async () => {
    check(text, options);
    const synthesis = engine();
    if (synthesis === null) {
      throw error('unavailable');
    }
    const utterance = new SpeechSynthesisUtterance(text);
    await useVoice(synthesis, utterance, options);
    utterance.rate = options.rate ?? 1;
    utterance.pitch = options.pitch ?? 1;
    utterance.volume = options.volume ?? 1;
    if (options.interrupt === true) {
      stopAll(synthesis);
    }
    const id = newId();
    if (navigator.userActivation?.hasBeenActive === false) {
      // Browsers refuse speech, some without an event, until the user has interacted with the page.
      setTimeout(() => failed.emit({id, message: NOT_ALLOWED}), 0);
      return id;
    }
    utterance.onstart = () => {
      if (has(id)) {
        started.emit({id});
      }
    };
    utterance.onend = () => {
      if (take(id)) {
        finished.emit({id});
      }
    };
    utterance.onerror = (event) => {
      if (!take(id)) {
        return;
      }
      if (event.error === 'interrupted' || event.error === 'canceled') {
        // Another script on the page cancelled it.
        stopped.emit({id});
      } else {
        failed.emit({
          id,
          message: FAILURES[event.error] ?? `The browser could not read it: ${event.error}.`,
        });
      }
    };
    utterance.onboundary = (event) => {
      if (event.name !== 'word' || !has(id)) {
        return;
      }
      const length = event.charLength || wordLength(text, event.charIndex);
      if (length > 0) {
        wordReached.emit({id, start: event.charIndex, length});
      }
    };
    utterance.onpause = () => {
      if (has(id)) {
        paused = true;
      }
    };
    utterance.onresume = () => {
      if (has(id)) {
        paused = false;
      }
    };
    queue.push({id, utterance});
    synthesis.speak(utterance);
    return id;
  });
}

export function stop(): Promise<void> {
  return inOrder(() => {
    const synthesis = engine();
    if (synthesis !== null) {
      stopAll(synthesis);
    }
  });
}

export function pause(): Promise<boolean> {
  return inOrder(() => {
    const synthesis = engine();
    if (synthesis === null || queue.length === 0) {
      return false;
    }
    synthesis.pause();
    paused = true;
    return true;
  });
}

export function resume(): Promise<boolean> {
  return inOrder(() => {
    const synthesis = engine();
    if (synthesis === null || !paused) {
      return false;
    }
    synthesis.resume();
    paused = false;
    return true;
  });
}

export function isSpeaking(): Promise<boolean> {
  return inOrder(() => queue.length > 0);
}

export function voices(): Promise<Voice[]> {
  return inOrder(async () => {
    const synthesis = engine();
    if (synthesis === null) {
      return [];
    }
    return (await loadVoices(synthesis))
      .map((voice): Voice => ({
        id: voice.voiceURI,
        name: voice.name,
        language: voice.lang.replace(/_/g, '-'),
        // Browsers do not tell how good a voice is.
        quality: 'default',
        needsNetwork: !voice.localService,
      }))
      .sort((a, b) => a.language.localeCompare(b.language) || a.name.localeCompare(b.name));
  });
}

export function onStarted(listener: (event: Utterance) => void): {remove(): void} {
  return started.add(listener);
}

export function onWordReached(listener: (event: SpokenWord) => void): {remove(): void} {
  return wordReached.add(listener);
}

export function onFinished(listener: (event: Utterance) => void): {remove(): void} {
  return finished.add(listener);
}

export function onStopped(listener: (event: Utterance) => void): {remove(): void} {
  return stopped.add(listener);
}

export function onFailed(listener: (event: SpeechFailure) => void): {remove(): void} {
  return failed.add(listener);
}
