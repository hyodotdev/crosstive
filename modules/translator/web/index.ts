// The Translator module on the web: the browser's Translator and Language Detector APIs.

import {moduleError} from 'crosstive/src/web';

import type {LanguageGuess, TranslateOptions, TranslatorAvailability} from '../src';

interface Pair {
  sourceLanguage: string;
  targetLanguage: string;
}

/** The parts of the browser's APIs the module uses, which TypeScript does not know yet. */
interface Browser {
  Translator?: {
    availability(pair: Pair): Promise<string>;
    create(pair: Pair): Promise<{translate(text: string): Promise<string>}>;
  };
  LanguageDetector?: {
    create(): Promise<{
      detect(text: string): Promise<{detectedLanguage: string; confidence: number}[]>;
      destroy(): void;
    }>;
  };
}

const browser = globalThis as Browser;

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Translator', 'TranslatorError', code, fields);

/** Runs the browser's work and tells its failures with the module's codes. */
async function failing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (reason) {
    const {name, message} = reason as DOMException;
    // Before a download the browser waits for a press.
    if (name === 'NotAllowedError' || name === 'NetworkError') throw error('not-downloaded');
    if (name === 'NotSupportedError') throw error('unsupported-languages');
    throw error('failed', {message});
  }
}

/** The translators the page made, since each takes a while to load. */
const translators = new Map<string, Promise<{translate(text: string): Promise<string>}>>();

function translator(from: string, to: string) {
  const api = browser.Translator;
  if (!api) throw error('unavailable');
  const key = `${from} ${to}`;
  const made =
    translators.get(key) ??
    failing(() => api.create({sourceLanguage: from, targetLanguage: to}));
  translators.set(key, made);
  made.catch(() => translators.delete(key));
  return made;
}

/** The language and its letters, such as `zh-Hant`. */
const written = (tag: string) => {
  try {
    const {language, script} = new Intl.Locale(tag).maximize();
    return `${language}-${script}`;
  } catch {
    return tag;
  }
};

export async function translate(text: string, options?: TranslateOptions): Promise<string> {
  const [translated] = await translateAll([text], options);
  return translated!;
}

export async function translateAll(
  texts: string[],
  options?: TranslateOptions,
): Promise<string[]> {
  if (!texts.some((text) => /\p{L}/u.test(text))) return texts;
  const from = options?.from ?? (await identify(texts.join('\n')))[0]?.language;
  if (from === undefined) throw error('unknown-language');
  const to = options?.to ?? navigator.language;
  if (written(from) === written(to)) return texts;
  const session = await translator(from, to);
  return failing(() => Promise.all(texts.map((text) => session.translate(text))));
}

export async function identify(text: string): Promise<LanguageGuess[]> {
  const api = browser.LanguageDetector;
  if (!/\p{L}/u.test(text)) return [];
  if (!api) throw error('unavailable');
  return failing(async () => {
    const detector = await api.create();
    try {
      return (await detector.detect(text))
        .filter(({detectedLanguage, confidence}) => detectedLanguage !== 'und' && confidence >= 0.01)
        .map(({detectedLanguage, confidence}) => ({language: detectedLanguage, confidence}));
    } finally {
      detector.destroy();
    }
  });
}

export async function languages(): Promise<string[]> {
  return [];
}

export async function availability(from: string, to: string): Promise<TranslatorAvailability> {
  const answer = await browser.Translator?.availability({
    sourceLanguage: from,
    targetLanguage: to,
  }).catch(() => 'unavailable');
  return answer === 'available' || answer === 'downloadable' || answer === 'downloading'
    ? answer
    : 'unsupported';
}

export async function prepare(from: string, to: string): Promise<void> {
  if ((await availability(from, to)) === 'unsupported') {
    throw error(browser.Translator ? 'unsupported-languages' : 'unavailable');
  }
  await translator(from, to);
}
