// The VisualEffects module on the web: CSS `backdrop-filter`. Browsers have no Liquid Glass.

import {createElement} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {
  BlurViewEvents,
  BlurViewHandle,
  BlurViewProps,
  EffectTint,
  GlassViewEvents,
  GlassViewHandle,
  GlassViewProps,
} from '../src';

export function isGlassAvailable(): boolean {
  return false;
}

export function isBlurAvailable(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'))
  );
}

/** A shade that follows the page's `color-scheme`, as the browser resolves it. */
function shade(tint: EffectTint | null | undefined, alpha: number): string {
  const light = `rgb(247 247 247 / ${alpha})`;
  const dark = `rgb(30 30 30 / ${alpha})`;
  return tint === 'light' ? light : tint === 'dark' ? dark : `light-dark(${light}, ${dark})`;
}

function backdrop(radius: number, layers: readonly string[]) {
  const filter = radius > 0 ? `blur(${radius}px)` : 'none';
  return createElement('div', {
    style: {
      position: 'absolute',
      inset: 0,
      // A browser does not clip the blur to the round corners of a parent.
      borderRadius: 'inherit',
      backdropFilter: filter,
      WebkitBackdropFilter: filter,
      backgroundImage: layers.map((color) => `linear-gradient(${color}, ${color})`).join(', '),
    },
  });
}

export const BlurView: WebView<BlurViewProps, BlurViewEvents, BlurViewHandle> = ({intensity, tint}) => {
  const strength = Math.min(Math.max(intensity ?? 0.5, 0), 1);
  // Without a blur only the color keeps text readable.
  const alpha = isBlurAvailable() ? strength * 0.6 : Math.min(strength * 1.8, 0.92);
  return backdrop(strength * 50, [shade(tint, alpha)]);
};

export const GlassView: WebView<GlassViewProps, GlassViewEvents, GlassViewHandle> = ({
  variant,
  color,
  tint,
}) => {
  const clear = variant === 'clear';
  const alpha = isBlurAvailable() ? (clear ? 0.15 : 0.45) : clear ? 0.6 : 0.9;
  // The first layer is on top.
  const layers = [shade(tint, alpha)];
  if (color != null && /^#([\da-f]{6}|[\da-f]{8})$/i.test(color)) {
    layers.unshift(`color-mix(in srgb, ${color} 70%, transparent)`);
  }
  return backdrop(clear ? 8 : 20, layers);
};

export {MeshGradientView} from './mesh';
