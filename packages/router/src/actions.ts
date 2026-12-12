// Chooses the navigation action that takes the app from where it is to the
// state a URL describes.

import { NOT_FOUND } from "./tree";

/** How a move treats the screens already open. */
export type Mode = "navigate" | "push" | "replace";

type TargetRoute = {
  name: string;
  params?: object;
  /** The URL that named the route; the address bar shows it again. */
  path?: string;
  state?: TargetState;
};

/** What `getStateFromPath` returns: the routes a URL names. */
export type TargetState = { index?: number; routes: TargetRoute[] };

type CurrentRoute = { name: string; state?: unknown };

/** The mounted navigation state, as the container reports it. */
export type CurrentState = {
  key: string;
  type: string;
  index: number;
  routes: CurrentRoute[];
};

/** An action for one navigator, named by `target`. */
export type RouteAction = {
  type: "NAVIGATE" | "PUSH" | "REPLACE";
  payload: { name: string; params?: object; path?: string; pop?: true };
  target: string;
};

const last = (state: TargetState) =>
  state.routes[state.index ?? state.routes.length - 1] as TargetRoute;

const mounted = (state: unknown): state is CurrentState =>
  typeof state === "object" && state !== null && "key" in state;

/** The params that open `route` and, below it, the screens it names. */
function params(route: TargetRoute): object | undefined {
  if (!route.state) return route.params;
  const child = last(route.state);
  return {
    ...route.params,
    screen: child.name,
    params: params(child),
    path: child.path,
  };
}

/**
 * The action that opens `target` from `current`. It goes to the deepest
 * navigator both share, so a push inside a tab adds one screen to that tab
 * and not a second set of tabs.
 */
export function routeAction(
  current: CurrentState,
  target: TargetState,
  mode: Mode,
): RouteAction {
  let navigator = current;
  let route = last(target);
  for (;;) {
    const focused = navigator.routes[navigator.index];
    if (
      !route.state ||
      focused?.name !== route.name ||
      !mounted(focused.state)
    ) {
      break;
    }
    navigator = focused.state;
    route = last(route.state);
  }
  // Only a stack adds or swaps a screen; tabs switch to the one they have.
  // Only NAVIGATE keeps the URL, which is all the unmatched screen has.
  const type =
    mode === "navigate" ||
    navigator.type !== "stack" ||
    route.name === NOT_FOUND
      ? "NAVIGATE"
      : mode === "push"
        ? "PUSH"
        : "REPLACE";
  const payload: RouteAction["payload"] = { name: route.name };
  const routeParams = params(route);
  if (routeParams) payload.params = routeParams;
  if (route.path) payload.path = route.path;
  // Returns to the screen when the stack already has it below.
  if (type === "NAVIGATE" && route.name !== NOT_FOUND) payload.pop = true;
  return { type, payload, target: navigator.key };
}
