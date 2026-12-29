// The module objects facades get on the web, built from the generated glue.

import type {ElementType} from 'react';

import {CrosstiveError} from '../errors';
import {
  bytesArgument,
  internalError,
  moduleError,
  typeError,
  unavailableError,
  type Codec,
  type ErrorCodec,
} from './codecs';
import type {Files} from './files';
import {WasmModule} from './host';
import {registerViews} from './views';
import {Reader, Writer} from './wire';

/** One member as the generated glue describes it. `name` is the JavaScript name. */
export type Member =
  | {
      readonly kind: 'sync' | 'async';
      readonly name: string;
      /** The C ABI member: `cts_<module>_<symbol>`. */
      readonly symbol: string;
      readonly params: readonly (readonly [string, Codec])[];
      readonly returns: Codec;
      readonly error: ErrorCodec | null;
    }
  | {readonly kind: 'event'; readonly name: string; readonly symbol: string; readonly payload: Codec}
  /** A member the web lacks. `call` is the kind it has elsewhere. */
  | {
      readonly kind: 'unavailable';
      readonly name: string;
      readonly call: 'sync' | 'async' | 'event';
    };

/** A module implemented in Rust, loaded from its `.wasm` asset. */
export interface RustModule {
  readonly kind: 'rust';
  readonly name: string;
  readonly prefix: string;
  readonly wasm: unknown;
  readonly members: readonly Member[];
}

/**
 * A module implemented on the web in TypeScript, in the module's `web/`. An
 * implementation may export `start()`, which the entry awaits before the app
 * loads, to read what the browser only reports asynchronously.
 */
export interface PlatformModule {
  readonly kind: 'platform';
  readonly name: string;
  readonly members: readonly Member[];
  readonly implementation: Readonly<Record<string, unknown>>;
  /** The component `web/` exports for each view the web draws. */
  readonly views?: Readonly<Record<string, ElementType>>;
}

export type ModuleDefinition = RustModule | PlatformModule;

type Method = (...args: unknown[]) => unknown;
type Subscription = {remove(): void};

const loaded = new Map<string, Record<string, Method>>();

/** The module object `requireModule` returns on the web. */
export function loadedModule(name: string): unknown {
  const module = loaded.get(name);
  if (module === undefined) {
    throw new Error(`Crosstive${name} is not loaded. Add the module to the app and run \`npx crosstive build web\`.`);
  }
  return module;
}

type Params = readonly (readonly [string, Codec])[];

/** Every argument of a call, with those left out at the end filled in. */
export function allArgs(module: string, member: string, params: Params, args: readonly unknown[]): unknown[] {
  const leftOut = params.map(([name, codec]) => codec.leftOut?.(name));
  const required = leftOut.lastIndexOf(undefined) + 1;
  if (args.length < required) {
    throw new TypeError(`${module}.${member} takes ${required} arguments, got ${args.length}.`);
  }
  return leftOut.map((value, index) => (index >= required && args[index] === undefined ? value : args[index]));
}

function requireListener(listener: unknown): asserts listener is (value: unknown) => void {
  if (typeof listener !== 'function') {
    throw new TypeError('Expected a function for `listener`.');
  }
}

/** Every listener of one event shares one source, started by the first. */
function event(start: (emit: (value: unknown) => void) => Subscription) {
  const listeners = new Map<number, (value: unknown) => void>();
  let source: Subscription | null = null;
  let next = 1;
  return (listener: unknown): Subscription => {
    requireListener(listener);
    const id = next++;
    listeners.set(id, listener);
    if (source === null) {
      try {
        source = start((value) => {
          for (const each of listeners.values()) {
            each(value);
          }
        });
      } catch (error) {
        listeners.delete(id);
        throw error;
      }
    }
    return {
      remove() {
        if (listeners.delete(id) && listeners.size === 0 && source !== null) {
          source.remove();
          source = null;
        }
      },
    };
  };
}

/** Does what the native glue does: only an async member fails. */
function unavailable(module: string, member: Member & {kind: 'unavailable'}): Method {
  switch (member.call) {
    case 'async':
      return () => Promise.reject(unavailableError(module, member.name));
    case 'event':
      return () => ({remove() {}});
    case 'sync':
      return () => null;
  }
}

function rustMethods(host: WasmModule, members: readonly Member[]): Record<string, Method> {
  const methods: Record<string, Method> = {};
  for (const member of members) {
    if (member.kind === 'unavailable') {
      methods[member.name] = unavailable(host.name, member);
    } else if (member.kind === 'event') {
      methods[member.name] = event((emit) => {
        const context = host.subscribe(member.symbol, (data) => emit(member.payload.read(new Reader(data))));
        return {remove: () => host.unsubscribe(member.symbol, context)};
      });
    } else {
      const call = member.kind === 'sync' ? host.sync.bind(host) : host.async.bind(host);
      methods[member.name] = (...args) => {
        const all = allArgs(host.name, member.name, member.params, args);
        return call(member.symbol, member.params, member.returns, member.error, all);
      };
    }
  }
  return methods;
}

/**
 * Checks a value against its codec and returns it as the C++ glue would give
 * it back: a record through the wire format, bytes as a new ArrayBuffer.
 */
function conform(codec: Codec, value: unknown, what: string): unknown {
  switch (codec.pass) {
    case 'nothing':
      return undefined;
    case 'text':
      return typeof value === 'string' ? value : typeError('a string', what);
    case 'bytes':
      return (codec.fromJs(value, what) as Uint8Array).slice().buffer;
    default: {
      const w = new Writer();
      codec.write(w, value, what);
      return codec.read(new Reader(w.bytes()));
    }
  }
}

/**
 * Checks arguments and returns what a web implementation gets: what native
 * code would, so bytes arrive as a new ArrayBuffer.
 */
function check(params: Params, args: readonly unknown[]): unknown[] {
  return params.map(([name, codec], index) => {
    const value = args[index];
    if (codec.pass === 'scalar') {
      codec.fromJs(value, name);
    } else if (codec.pass === 'bytes') {
      return bytesArgument(value, name).slice().buffer;
    } else {
      conform(codec, value, name);
    }
    return value;
  });
}

/**
 * Passes what an implementation returned through its codec. A value that
 * does not fit the spec, or a throw that is not a module error, becomes
 * `internal`.
 */
function settle(module: string, codec: Codec, run: () => unknown): unknown {
  try {
    return conform(codec, run(), 'result');
  } catch (error) {
    throw error instanceof CrosstiveError ? error : internalError(module, String(error));
  }
}

function platformMethods(definition: PlatformModule): Record<string, Method> {
  const {name: module, implementation} = definition;
  const methods: Record<string, Method> = {};
  for (const member of definition.members) {
    if (member.kind === 'unavailable') {
      methods[member.name] = unavailable(module, member);
      continue;
    }
    const run = implementation[member.name];
    if (typeof run !== 'function') {
      throw new Error(`${module}'s web implementation has no \`${member.name}\`.`);
    }
    if (member.kind === 'event') {
      methods[member.name] = event(
        (emit) => run((value: unknown) => emit(settle(module, member.payload, () => value))) as Subscription,
      );
    } else if (member.kind === 'sync') {
      methods[member.name] = (...args) => {
        const checked = check(member.params, allArgs(module, member.name, member.params, args));
        return settle(module, member.returns, () => run(...checked));
      };
    } else {
      methods[member.name] = (...args) => {
        const checked = check(member.params, allArgs(module, member.name, member.params, args));
        // It begins at once, so a `stop` right after it finds something to stop.
        return new Promise((resolve) => resolve(run(...checked))).then(
          (value) => settle(module, member.returns, () => value),
          (error) =>
            settle(module, member.returns, () => {
              throw error;
            }),
        );
      };
    }
  }
  return methods;
}

/** Every member fails with the message `why` gives for it. */
function notLoaded(definition: ModuleDefinition, why: (member: string) => string): Record<string, Method> {
  const methods: Record<string, Method> = {};
  for (const member of definition.members) {
    const fail = () =>
      moduleError(definition.name, 'CrosstiveError', 'unavailable', {message: why(member.name)});
    const promise = member.kind === 'async' || (member.kind === 'unavailable' && member.call === 'async');
    methods[member.name] = promise
      ? () => Promise.reject(fail())
      : () => {
          throw fail();
        };
  }
  return methods;
}

function viewsOf(definition: ModuleDefinition): Readonly<Record<string, ElementType>> | undefined {
  return definition.kind === 'platform' ? definition.views : undefined;
}

async function methodsOf(
  definition: ModuleDefinition,
  files: Files,
  wasmUrl: (asset: unknown) => string,
): Promise<Record<string, Method>> {
  if (definition.kind === 'platform') {
    const methods = platformMethods(definition);
    const begin = definition.implementation.start;
    if (typeof begin === 'function') {
      await begin();
    }
    return methods;
  }
  const host = await WasmModule.load(definition.name, definition.prefix, wasmUrl(definition.wasm), files);
  return rustMethods(host, definition.members);
}

/**
 * Loads one module and makes it what `requireModule` returns. A module that
 * does not load fails when it is called, so the rest of the app still runs.
 */
export async function load(
  definition: ModuleDefinition,
  files: Files,
  wasmUrl: (asset: unknown) => string,
): Promise<void> {
  registerViews(definition.name, viewsOf(definition));
  let methods: Record<string, Method>;
  try {
    methods = await methodsOf(definition, files, wasmUrl);
  } catch (error) {
    const message = `${definition.name} did not load: ${String(error)}`;
    console.error(message);
    methods = notLoaded(definition, () => message);
  }
  loaded.set(definition.name, methods);
}

/** What `member` does on a server that waits for no answer of it, or nothing. */
function skippedOnServer(module: string, member: Member): Method | undefined {
  switch (member.kind) {
    case 'unavailable':
      return unavailable(module, member);
    case 'event':
      return () => ({remove() {}});
    default:
      return member.returns.pass === 'nothing'
        ? () => (member.kind === 'async' ? Promise.resolve() : undefined)
        : undefined;
  }
}

/**
 * Makes `requireModule` return the module on a server that renders pages. The
 * browser runs the same code again, so only a call that has to answer fails.
 */
export function loadOnServer(definition: ModuleDefinition): void {
  const {name} = definition;
  registerViews(name, viewsOf(definition));
  const methods = notLoaded(
    definition,
    (member) =>
      `${name}.${member} was called while a server rendered the page, where there is no device. Call it in an effect or an event handler.`,
  );
  for (const member of definition.members) {
    methods[member.name] = skippedOnServer(name, member) ?? methods[member.name]!;
  }
  loaded.set(name, methods);
}
