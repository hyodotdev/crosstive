// What the native and the web component of a view share.

import type {ComponentType, ForwardRefExoticComponent, Ref, RefAttributes} from 'react';
import type {ViewProps} from 'react-native';

/** The fields of a props record as a component takes them: one that may be `null` may be left out. */
export type ViewFields<P> = {
  [K in keyof P as null extends P[K] ? never : K]: P[K];
} & {[K in keyof P as null extends P[K] ? K : never]?: P[K]};

/**
 * The component of a view a module declares. Generated facades export one per
 * view.
 *
 * `P` is the props record, `E` the event handlers, and `H` what a `ref` holds.
 */
export type ViewComponent<P, E, H> = ForwardRefExoticComponent<
  ViewFields<P> & E & Omit<ViewProps, 'children'> & RefAttributes<H>
>;

/**
 * The component a module's `web/` exports for a view. It gets the fields, the
 * handlers, and the `ref`, and fills its parent, which has the view's `style`.
 */
export type WebView<P, E, H> = ComponentType<ViewFields<P> & E & {ref?: Ref<H>}>;

/** One view as its generated facade describes it. */
export interface ViewDefinition {
  /** Name of the view in the spec. */
  readonly name: string;
  /** Fields of the props record. */
  readonly props: readonly string[];
  /** The module member that sends props. */
  readonly update: string;
  /** The module member that says the component is gone. */
  readonly drop: string;
  /** The module member behind each command. */
  readonly commands: Readonly<Record<string, string>>;
  /** The module event behind each handler prop. */
  readonly events: Readonly<Record<string, string>>;
  /** The platforms that draw the view. */
  readonly platforms: readonly string[];
}

/** A view stays inside its container, and so inside the corners of `borderRadius`, unless the style says otherwise. */
const CLIPPED = {overflow: 'hidden'};

/**
 * The props of a component that are React Native's: not a field, a handler, or `children`.
 * The `style` clips what the view draws, unless it sets `overflow`.
 */
export function viewProps(props: Readonly<Record<string, unknown>>, definition: ViewDefinition): Record<string, unknown> {
  const rest: Record<string, unknown> = {style: CLIPPED};
  for (const key of Object.keys(props)) {
    if (key !== 'children' && !definition.props.includes(key) && !(key in definition.events)) {
      rest[key] = key === 'style' ? [CLIPPED, props.style] : props[key];
    }
  }
  return rest;
}
