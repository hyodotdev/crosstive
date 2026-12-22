import { AppState } from "react-native";

import { BackgroundTasks } from "@crosstive/background-tasks";
import { Kv } from "@crosstive/kv";

/** What the Night Shift sample schedules. */
export const TASK = "night-shift";
const KEY = "night-shift";

export type Shift = { at: number; appWas: string };

/** The runs so far, newest first. */
export const shifts = (): Shift[] => JSON.parse(Kv.get(KEY) ?? "[]");
export const clearShifts = () => Kv.remove(KEY);

const listeners = new Set<() => void>();
export function onShift(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// `index.js` imports this file, so it listens without a screen too.
BackgroundTasks.onStarted(({ id }) => {
  const shift = { at: Date.now(), appWas: AppState.currentState };
  Kv.set(KEY, JSON.stringify([shift, ...shifts()].slice(0, 20)));
  listeners.forEach((listener) => listener());
  BackgroundTasks.finish(id);
});
