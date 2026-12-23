import type {Startup} from '../src';

let readyMs: number | null = null;

export function startup(): Startup {
  const [paint] = performance.getEntriesByName('first-contentful-paint');
  return {firstScreenMs: paint?.startTime ?? null, readyMs};
}

export function markReady(): void {
  readyMs ??= performance.now();
}
