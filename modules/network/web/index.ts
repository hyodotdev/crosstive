// The Network module on the web: `navigator.onLine` and, in Chromium browsers,
// the Network Information API. `ipAddress` and `isAirplaneModeAndroid` do not run here.

import type {NetworkKind, NetworkState} from '../src';

/** The part of the Network Information API the module reads; TypeScript's DOM types lack it. */
interface NetworkInformation extends EventTarget {
  /** Chromium on Android and ChromeOS only. */
  readonly type?: string;
  readonly saveData?: boolean;
}

const connection = (): NetworkInformation | undefined =>
  (navigator as Navigator & {connection?: NetworkInformation}).connection;

const KINDS: Readonly<Record<string, NetworkKind>> = {
  wifi: 'wifi',
  cellular: 'cellular',
  ethernet: 'ethernet',
  none: 'none',
};

function current(): NetworkState {
  const info = connection();
  // A browser says it is online when it has any network, even one that does not reach the internet.
  const connected = navigator.onLine && info?.type !== 'none';
  return {
    connected,
    internetReachable: null,
    kind: connected ? (KINDS[info?.type ?? ''] ?? 'other') : 'none',
    expensive: null,
    constrained: info?.saveData ?? null,
  };
}

const same = (a: NetworkState, b: NetworkState): boolean =>
  a.connected === b.connected && a.kind === b.kind && a.constrained === b.constrained;

export async function state(): Promise<NetworkState> {
  return current();
}

export function onChanged(listener: (event: NetworkState) => void): {remove(): void} {
  // The state now is where changes start from, not a change.
  let last = current();
  const report = () => {
    const now = current();
    if (!same(last, now)) {
      last = now;
      listener(now);
    }
  };
  const info = connection();
  window.addEventListener('online', report);
  window.addEventListener('offline', report);
  info?.addEventListener('change', report);
  return {
    remove() {
      window.removeEventListener('online', report);
      window.removeEventListener('offline', report);
      info?.removeEventListener('change', report);
    },
  };
}
