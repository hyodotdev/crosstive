// The Device module on the web.

import {moduleError} from 'crosstive/src/web';

import type {BatteryState, SystemInfo} from '../src';

/** The Battery Status API, which Chromium browsers have. */
interface BatteryManager extends EventTarget {
  readonly level: number;
  readonly charging: boolean;
}

declare global {
  interface Navigator {
    getBattery?(): Promise<BatteryManager>;
    /** Chromium browsers have it. */
    readonly userAgentData?: {
      getHighEntropyValues(hints: string[]): Promise<{readonly model?: string}>;
    };
  }
}

let manager: BatteryManager | null = null;

let reportedModel: string | undefined;

/** Reads once what the browser only reports asynchronously. */
export async function start(): Promise<void> {
  const [battery, hints] = await Promise.all([
    navigator.getBattery?.().catch(() => null),
    navigator.userAgentData?.getHighEntropyValues(['model']).catch(() => null),
  ]);
  manager = battery ?? null;
  reportedModel = hints?.model;
}

export function model(): string {
  // `Mozilla/5.0 (iPhone; CPU iPhone OS ...`: the kind of device comes first.
  return reportedModel || (/\(([^;)]+)/.exec(navigator.userAgent)?.[1] ?? 'unknown');
}

export function isSimulator(): boolean {
  return false;
}

export function system(): SystemInfo {
  return {name: 'Web', version: navigator.userAgent};
}

export function battery(): BatteryState {
  return manager === null
    ? {level: null, charging: false}
    : {level: manager.level, charging: manager.charging};
}

export function onBatteryChanged(listener: (event: BatteryState) => void): {remove(): void} {
  const emit = () => listener(battery());
  manager?.addEventListener('levelchange', emit);
  manager?.addEventListener('chargingchange', emit);
  return {
    remove() {
      manager?.removeEventListener('levelchange', emit);
      manager?.removeEventListener('chargingchange', emit);
    },
  };
}
