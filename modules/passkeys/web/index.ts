// The Passkeys module on the web: the browser's own passkey dialogs.

import type {Json} from 'crosstive';
import {moduleError} from 'crosstive/src/web';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('Passkeys', 'PasskeysError', code, fields);

/** The options in the form TypeScript knows; the browser checks them. */
const typed = <T>(options: Json): T => options as unknown as T;

export const supported = (): boolean =>
  typeof PublicKeyCredential !== 'undefined' && 'parseCreationOptionsFromJSON' in PublicKeyCredential;

let open = false;

async function ask<T>(
  parse: () => T,
  show: (options: T) => Promise<Credential | null>,
): Promise<Json> {
  if (!supported()) throw error('unavailable');
  if (open) throw error('busy');
  let parsed: T;
  try {
    parsed = parse();
  } catch (cause) {
    throw error('invalid-options', {message: String(cause)});
  }
  open = true;
  try {
    const credential = (await show(parsed)) as PublicKeyCredential | null;
    return (credential?.toJSON() ?? null) as Json;
  } catch (cause) {
    if (!(cause instanceof DOMException)) {
      throw error('invalid-options', {message: String(cause)});
    }
    // Browsers do not tell a closed dialog from a passkey they lack.
    if (cause.name === 'NotAllowedError' || cause.name === 'AbortError') return null;
    if (cause.name === 'InvalidStateError') throw error('exists');
    throw error('failed', {message: cause.message});
  } finally {
    open = false;
  }
}

export const create = (options: Json): Promise<Json> =>
  ask(
    () => PublicKeyCredential.parseCreationOptionsFromJSON(typed(options)),
    (publicKey) => navigator.credentials.create({publicKey}),
  );

export const get = (options: Json): Promise<Json> =>
  ask(
    () => PublicKeyCredential.parseRequestOptionsFromJSON(typed(options)),
    (publicKey) => navigator.credentials.get({publicKey}),
  );
