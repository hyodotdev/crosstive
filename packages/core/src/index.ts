import {TurboModuleRegistry, type TurboModule} from 'react-native';

import {registerErrors, type ErrorClass} from './errors';

export {CrosstiveError, type ErrorFields, type Subscription} from './errors';
export {type Json} from './json';
export {createView, type ViewComponent, type ViewDefinition, type ViewFields} from './views';

/**
 * Returns a module's native object. Generated facades call this; app code
 * imports the facade instead.
 *
 * @param name Module name from the spec: `Kv`.
 * @param errors The module's error classes, keyed by their spec names.
 */
export function requireModule<T>(
  name: string,
  errors: Readonly<Record<string, ErrorClass>> = {},
): T {
  registerErrors(name, errors);
  const native: TurboModule = TurboModuleRegistry.getEnforcing(
    `Crosstive${name}`,
  );
  return native as unknown as T;
}
