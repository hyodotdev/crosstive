// The React component of a view a module declares, on the web: a `View` with
// the component the module's `web/` exports inside it.

import {createElement, forwardRef, type ElementType} from 'react';
import {View} from 'react-native';

import {viewProps, type ViewComponent, type ViewDefinition} from '../viewDefinition';

export type {ViewComponent, ViewDefinition, ViewFields, WebView} from '../viewDefinition';

const loaded = new Map<string, Readonly<Record<string, ElementType>>>();

/** Makes the views of `module` what its components draw. */
export function registerViews(module: string, views: Readonly<Record<string, ElementType>> = {}): void {
  loaded.set(module, views);
}

/**
 * Returns a view's component. Generated facades call this; app code imports
 * the facade instead. A view the web lacks draws an empty `View`.
 *
 * @param module Module name from the spec: `Image`.
 */
export function createView<P, E, H>(module: string, definition: ViewDefinition): ViewComponent<P, E, H> {
  const Component = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    const view = loaded.get(module)?.[definition.name];
    const rest = viewProps(props, definition);
    if (view === undefined) {
      return createElement(View, rest);
    }
    const own = Object.fromEntries(Object.entries(props).filter(([key]) => !(key in rest) && key !== 'children'));
    return createElement(View, rest, createElement(view, {...own, ref}));
  });
  Component.displayName = definition.name;
  return Component as unknown as ViewComponent<P, E, H>;
}
