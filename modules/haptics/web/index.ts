// The Haptics module on the web: the Vibration API, which Android browsers have.

import type {ImpactStyle, Outcome} from '../src';

/** Pulses and pauses in turn, in milliseconds, as long as on Android. */
const IMPACTS: Record<ImpactStyle, number> = {
  light: 50,
  medium: 43,
  heavy: 60,
  soft: 50,
  rigid: 43,
};
const OUTCOMES: Record<Outcome, number[]> = {
  success: [40, 100, 40],
  warning: [40, 120, 60],
  error: [60, 100, 40, 80, 50],
};

function play(pattern: VibratePattern): void {
  navigator.vibrate?.(pattern);
}

export function impact(style: ImpactStyle): void {
  play(IMPACTS[style]);
}

export function selection(): void {
  play(50);
}

export function notification(outcome: Outcome): void {
  play(OUTCOMES[outcome]);
}
