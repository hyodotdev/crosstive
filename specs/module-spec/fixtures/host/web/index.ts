// Generator fixture: the TypeScript implementation of the Host module.

import type {Json} from 'crosstive';
import {moduleError} from 'crosstive/src/web';

import type {Color, Document, Profile, Shape, Tick} from '../src';

/** How often `tick` emits, in milliseconds. */
const TICK_INTERVAL = 20;

let camera = false;

/** Reads whether there is a camera, since the browser only reports it asynchronously. */
export async function start(): Promise<void> {
  const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []);
  camera = (devices ?? []).some((device) => device.kind === 'videoinput');
}

export function ping(): void {}

export const add = (a: number, b: number): number => a + b;

const same = <T>(value: T): T => value;

export const echoBool = same<boolean>;
export const echoI8 = same<number>;
export const echoI16 = same<number>;
export const echoI32 = same<number>;
export const echoI64 = same<bigint>;
export const echoU8 = same<number>;
export const echoU16 = same<number>;
export const echoU32 = same<number>;
export const echoU64 = same<bigint>;
export const echoF32 = same<number>;
export const echoString = same<string>;
export const echoOption = same<string | null>;
export const echoList = same<number[]>;
export const echoMap = same<Record<string, number>>;
export const echoProfile = same<Profile>;
export const echoShape = same<Shape>;
export const echoColor = same<Color>;
export const echoJson = same<Json>;
export const echoOptionalJson = same<Json | null>;
export const echoDocument = same<Document>;

// Native code sends NaN and JavaScript gets `null`; here a NaN result is an `internal` error.
export const sampleJson = (): Json => ({nan: null, list: [1, 'two', null]});

export function xorBytes(value: ArrayBuffer, key: number): ArrayBuffer {
  return new Uint8Array(value).map((byte) => byte ^ key).buffer;
}

export function fail(code: number): number {
  if (code === 1) {
    throw moduleError('Host', 'HostError', 'not-ready');
  }
  if (code === 2) {
    throw moduleError('Host', 'HostError', 'rejected', {
      reason: 'the fixture rejects code 2',
      requested: code,
    });
  }
  return code;
}

// Browsers wait at least 4 ms for a repeated `setTimeout`, even of 0.
export const delayedAdd = async (a: number, b: number, delayMs: number): Promise<number> => {
  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return a + b;
};

export const delayedProfile = async (value: Profile): Promise<Profile> => value;

export const failLater = async (code: number): Promise<number> => fail(code);

const notes: number[] = [];

export const note = async (value: number): Promise<void> => {
  notes.push(value);
  await new Promise((resolve) => setTimeout(resolve, 1));
};

export const takeNotes = (): number[] => notes.splice(0);

export function onTick(listener: (event: Tick) => void): {remove(): void} {
  let count = 0;
  const timer = setInterval(() => {
    count += 1;
    listener({count, label: String(count), detail: {count, odd: count % 2 === 1}});
  }, TICK_INTERVAL);
  return {remove: () => clearInterval(timer)};
}

export const hasCamera = (): boolean => camera;
