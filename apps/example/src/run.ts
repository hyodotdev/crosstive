import {
  type AreaCrossing,
  BackgroundLocation,
  type TrackedPosition,
} from "@crosstive/background-location";
import { Kv } from "@crosstive/kv";

import { platform } from "./platform";

// The number grows with `Run`, so what an older app wrote is not read.
const KEY = "run2";

type Run = { positions: TrackedPosition[]; crossings: AreaCrossing[] };

/** What the Run Tracker sample recorded. */
export const run = (): Run =>
  JSON.parse(Kv.get(KEY) ?? '{"positions":[],"crossings":[]}');

export const clearRun = () => save({ ...run(), positions: [] });

/** The length of the way, from position to position. */
export function meters(positions: TrackedPosition[]): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  return positions.slice(1).reduce((sum, to, index) => {
    const from = positions[index]!;
    const east =
      radians(to.longitude - from.longitude) * Math.cos(radians(to.latitude));
    const north = radians(to.latitude - from.latitude);
    return sum + Math.hypot(east, north) * 6_371_000;
  }, 0);
}

const listeners = new Set<() => void>();
export function onRun(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function save(next: Run) {
  Kv.set(KEY, JSON.stringify(next));
  listeners.forEach((listener) => listener());
}

// `index.js` imports this file, so it listens without a screen too.
if (platform === "ios" || platform === "android") {
  BackgroundLocation.onMoved((positions) => {
    const { positions: before, crossings } = run();
    save({ positions: [...before, ...positions].slice(-2000), crossings });
  });
  BackgroundLocation.onCrossed((crossing) => {
    const { positions, crossings } = run();
    save({ positions, crossings: [crossing, ...crossings].slice(0, 20) });
  });
}
