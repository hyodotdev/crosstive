// Shared by the native and the web entry of `crosstive`.

/** What a native module sends with an error: `module`, `code`, and the variant's fields. */
export type ErrorFields = {
  readonly module: string;
  readonly code: string;
  readonly message?: string;
} & Readonly<Record<string, unknown>>;

/**
 * Base of every error a Crosstive module throws.
 *
 * A module's own errors are subclasses, so `instanceof` tells them apart.
 * The framework itself uses this class with one of two codes: `unavailable`,
 * when an async member does not work on this platform or a module could not
 * load, and `internal`, for a failure inside the native module.
 */
export class CrosstiveError extends Error {
  constructor(fields: ErrorFields) {
    super(fields.message ?? `${fields.module}: ${fields.code}`);
    Object.assign(this, fields);
  }
}

// Declared apart from the class: React Native's Babel preset rejects
// `declare` fields, and a plain field would overwrite what the constructor
// assigns.
export interface CrosstiveError {
  /** Name of the module that threw: `Kv`. */
  readonly module: string;
  /** What went wrong, in kebab-case: `not-found`. */
  readonly code: string;
}

/** Returned when a listener is added to an event. */
export interface Subscription {
  /** Stops delivery to the listener. Calling it again does nothing. */
  remove(): void;
}

/** A module's error class. */
export type ErrorClass = new (fields: ErrorFields) => CrosstiveError;

/** What the codes of each error class mean: the message of an error that brings none. */
export type ErrorMessages = Readonly<Record<string, Readonly<Record<string, string>>>>;

const known = new Map<string, {Class: ErrorClass; messages?: Readonly<Record<string, string>>}>();

/** Records a module's error classes so the errors it throws are their instances. */
export function registerErrors(
  name: string,
  errors: Readonly<Record<string, ErrorClass>>,
  messages: ErrorMessages,
): void {
  for (const [errorName, Class] of Object.entries(errors)) {
    known.set(`${name}.${errorName}`, {Class, messages: messages[errorName]});
  }
}

declare global {
  // Native code calls this to build the error it throws.
  var __crosstiveError: (name: string, fields: ErrorFields) => CrosstiveError;
}

globalThis.__crosstiveError = (name, fields) => {
  const {Class, messages} = known.get(`${fields.module}.${name}`) ?? {Class: CrosstiveError};
  const message = fields.message ?? messages?.[fields.code];
  const error = new Class(message === undefined ? fields : {...fields, message});
  // Set from the spec name: a minifier may rename the class.
  error.name = name;
  return error;
};
