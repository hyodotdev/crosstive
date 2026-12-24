// The Foldable module on the web: the Device Posture API and the Viewport Segments API, which
// Chromium browsers have. Other browsers never tell of a fold.

import type {Fold, FoldChange, FoldState} from '../src';

/** The parts of the two APIs the module reads; TypeScript's DOM types lack them. */
interface DevicePosture extends EventTarget {
  readonly type: 'continuous' | 'folded';
}

const posture = (): DevicePosture | undefined =>
  (navigator as Navigator & {devicePosture?: DevicePosture}).devicePosture;

const segments = (): readonly DOMRect[] =>
  (window as Window & {viewport?: {segments?: readonly DOMRect[] | null}}).viewport?.segments ?? [];

/** The gap between the two parts of the window, in reading order. */
function fold(): Fold | null {
  const [first, second] = segments();
  if (!first || !second) return null;
  const vertical = second.left >= first.right;
  return {
    direction: vertical ? 'vertical' : 'horizontal',
    x: vertical ? first.right : first.left,
    y: vertical ? first.top : first.bottom,
    width: vertical ? second.left - first.right : first.width,
    height: vertical ? first.height : second.top - first.bottom,
    partsWindow: true,
  };
}

function current(): FoldState | null {
  const found = fold();
  const bent = posture()?.type === 'folded';
  // A flat device looks like one that does not fold.
  if (!bent && !found) return null;
  return {posture: bent ? 'half-open' : 'flat', angle: null, fold: found};
}

export async function state(): Promise<FoldState | null> {
  return current();
}

export function onChanged(listener: (event: FoldChange) => void): {remove(): void} {
  // The state now is where changes start from, not a change.
  let last = JSON.stringify(current());
  const report = () => {
    const now = current();
    const text = JSON.stringify(now);
    if (text === last) return;
    last = text;
    listener({state: now});
  };
  const device = posture();
  device?.addEventListener('change', report);
  window.addEventListener('resize', report);
  return {
    remove() {
      device?.removeEventListener('change', report);
      window.removeEventListener('resize', report);
    },
  };
}
