// The React component of a view a module declares, on iOS, tvOS, and Android.

import {
  createElement,
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  NativeComponentRegistry,
  Platform,
  TurboModuleRegistry,
  View,
  type HostComponent,
  type ViewProps,
} from 'react-native';

import type {Subscription} from './errors';
import {viewProps, type ViewComponent, type ViewDefinition} from './viewDefinition';

export type {ViewComponent, ViewDefinition, ViewFields} from './viewDefinition';

type Method = (...args: unknown[]) => unknown;
type Handler = (value: unknown) => void;
type ContainerProps = ViewProps & {viewType: string; viewId: number};

const platform = Platform.OS === 'ios' && Platform.isTV ? 'tvos' : Platform.OS;

// Names one view across every module. Native code treats 0 as none.
let nextId = 1;

const containers = new Map<string, HostComponent<ContainerProps>>();

/** The native component every view of `module` is mounted in. */
function container(module: string): HostComponent<ContainerProps> {
  const name = `Crosstive${module}View`;
  let found = containers.get(name);
  if (found === undefined) {
    found = NativeComponentRegistry.get<ContainerProps>(name, () => ({
      uiViewClassName: name,
      validAttributes: {viewType: true, viewId: true},
    }));
    containers.set(name, found);
  }
  return found;
}

function methods(module: string): Record<string, Method> {
  return TurboModuleRegistry.getEnforcing(`Crosstive${module}`) as unknown as Record<string, Method>;
}

/** The handlers of one native event by view id, and the subscription they share. */
interface Source {
  readonly handlers: Map<number, Handler>;
  subscription: Subscription | null;
}

const sources = new Map<string, Source>();

/** Calls `handler` with each `event` of the view `id`. One native subscription serves every view. */
function listen(module: string, event: string, id: number, handler: Handler): () => void {
  const key = `${module}.${event}`;
  let source = sources.get(key);
  if (source === undefined) {
    source = {handlers: new Map(), subscription: null};
    sources.set(key, source);
  }
  const {handlers} = source;
  handlers.set(id, handler);
  source.subscription ??= methods(module)[event]((payload: {viewId: number; value?: unknown}) => {
    handlers.get(payload.viewId)?.(payload.value);
  }) as Subscription;
  return () => {
    handlers.delete(id);
    if (handlers.size === 0) {
      source.subscription?.remove();
      source.subscription = null;
    }
  };
}

/**
 * Returns a view's component. Generated facades call this; app code imports
 * the facade instead.
 *
 * @param module Module name from the spec: `Image`.
 */
export function createView<P, E, H>(module: string, definition: ViewDefinition): ViewComponent<P, E, H> {
  const drawn = definition.platforms.includes(platform);
  const handlerNames = Object.keys(definition.events);

  const Component = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    const [id] = useState(() => {
      // Starts the module before the first container mounts: native code takes a
      // container that came earlier for one of the JavaScript before a reload.
      if (drawn) {
        methods(module);
      }
      return nextId++;
    });
    const latest = useRef(props);
    latest.current = props;

    // Listens before the first props go, so nothing the view emits is lost.
    const listened = handlerNames.map((name) => props[name] !== undefined);
    useLayoutEffect(() => {
      if (!drawn) {
        return undefined;
      }
      const stops = handlerNames
        .filter((_, index) => listened[index])
        .map((name) =>
          listen(module, definition.events[name], id, (value) => {
            const handler = latest.current[name];
            if (typeof handler === 'function') {
              handler(value);
            }
          }),
        );
      return () => stops.forEach((stop) => stop());
    }, listened);

    useLayoutEffect(() => {
      if (!drawn) {
        return undefined;
      }
      return () => {
        methods(module)[definition.drop](id);
      };
    }, [id]);

    const values = definition.props.map((name) => props[name] ?? null);
    useLayoutEffect(() => {
      if (drawn) {
        const record = Object.fromEntries(definition.props.map((name, index) => [name, values[index]]));
        methods(module)[definition.update](id, record);
      }
    }, values);

    useImperativeHandle(
      ref,
      () =>
        Object.fromEntries(
          Object.entries(definition.commands).map(([name, method]) => [
            name,
            (...args: unknown[]) => {
              if (drawn) {
                methods(module)[method](id, ...args);
              }
            },
          ]),
        ),
      [id],
    );

    const rest = viewProps(props, definition);
    return drawn
      ? createElement(container(module), {...rest, viewType: definition.name, viewId: id})
      : createElement(View, rest);
  });
  Component.displayName = definition.name;
  return Component as unknown as ViewComponent<P, E, H>;
}
