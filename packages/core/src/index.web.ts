import {registerErrors, type ErrorClass, type ErrorMessages} from './errors';
import {loadedModule} from './web/modules';

export {CrosstiveError, type ErrorFields, type Subscription} from './errors';
export {type Json} from './json';
export {createView, type ViewComponent, type ViewDefinition, type ViewFields} from './web/views';

/**
 * Returns a module's object. Generated facades call this; app code imports
 * the facade instead. On the web, the entry loaded every module before the app.
 *
 * @param name Module name from the spec: `Kv`.
 * @param errors The module's error classes, keyed by their spec names.
 * @param messages What each code means, for errors that carry no message.
 */
export function requireModule<T>(
  name: string,
  errors: Readonly<Record<string, ErrorClass>> = {},
  messages: ErrorMessages = {},
): T {
  registerErrors(name, errors, messages);
  return loadedModule(name) as T;
}
