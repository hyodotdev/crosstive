// MeshGradientView on the web: a small canvas, which the browser stretches smoothly.

import {createElement, useEffect, useRef} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {MeshGradientViewEvents, MeshGradientViewHandle, MeshGradientViewProps} from '../src';

/** Pixels along a side of the canvas. */
const SIDE = 96;

/** Triangles along a side of a cell. */
const STEPS = 12;

/** The points of a grid, row by row: x, y, and the color's red, green, blue, and alpha from 0 to 1. */
interface Mesh {
  columns: number;
  points: number[][];
}

/** Nothing when the colors or points do not fill the grid. */
function meshOf({columns, colors, points}: MeshGradientViewProps): Mesh | null {
  const rows = colors.length / columns;
  const isWhole =
    columns >= 2 &&
    rows >= 2 &&
    Number.isInteger(rows) &&
    (points == null || points.length === colors.length) &&
    colors.every((color) => /^#([\da-f]{6}|[\da-f]{8})$/i.test(color));
  if (!isWhole) {
    return null;
  }
  return {
    columns,
    points: colors.map((color, index) => {
      const {x, y} = points?.[index] ?? {
        x: (index % columns) / (columns - 1),
        y: Math.floor(index / columns) / (rows - 1),
      };
      const channels = `${color}ff`.slice(1, 9).match(/../g) ?? [];
      return [x, y, ...channels.map((channel) => parseInt(channel, 16) / 255)];
    }),
  };
}

const mix = (from: Mesh, to: Mesh, part: number): Mesh => ({
  columns: to.columns,
  points: from.points.map((point, index) =>
    point.map((value, channel) => value + (to.points[index][channel] - value) * part),
  ),
});

const weights = (t: number) => [
  (((2 - t) * t - 1) * t) / 2,
  ((3 * t - 5) * t * t + 2) / 2,
  (((4 - 3 * t) * t + 1) * t) / 2,
  ((t - 1) * t * t) / 2,
];

/** The point `x` and `y` steps into the grid, on a Catmull-Rom surface through its points. */
function sample({columns, points}: Mesh, x: number, y: number): number[] {
  const rows = points.length / columns;
  /** A value of the grid, which goes on straight past its edges. */
  const at = (column: number, row: number, channel: number): number =>
    column < 0
      ? 2 * at(0, row, channel) - at(1, row, channel)
      : column >= columns
        ? 2 * at(columns - 1, row, channel) - at(columns - 2, row, channel)
        : row < 0
          ? 2 * at(column, 0, channel) - at(column, 1, channel)
          : row >= rows
            ? 2 * at(column, rows - 1, channel) - at(column, rows - 2, channel)
            : points[row * columns + column][channel];
  const column = Math.min(Math.floor(x / STEPS), columns - 2);
  const row = Math.min(Math.floor(y / STEPS), rows - 2);
  const across = weights(x / STEPS - column);
  const down = weights(y / STEPS - row);
  return points[0].map((_, channel) => {
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        sum += down[i] * across[j] * at(column + j - 1, row + i - 1, channel);
      }
    }
    return sum;
  });
}

function draw(canvas: HTMLCanvasElement, mesh: Mesh | null): void {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  const image = context.createImageData(SIDE, SIDE);
  if (mesh !== null) {
    const across = (mesh.columns - 1) * STEPS + 1;
    const down = (mesh.points.length / mesh.columns - 1) * STEPS + 1;
    const vertices = Array.from({length: across * down}, (_, index) =>
      sample(mesh, index % across, Math.floor(index / across)),
    );
    for (let row = 0; row < down - 1; row++) {
      for (let column = 0; column < across - 1; column++) {
        const corner = row * across + column;
        const [a, b, c, d] = [corner, corner + 1, corner + across, corner + across + 1].map(
          (index) => vertices[index],
        );
        fill(image, a, b, c);
        fill(image, b, d, c);
      }
    }
  }
  context.putImageData(image, 0, 0);
}

/** Draws a triangle whose corners have their own colors. */
function fill({data}: ImageData, p: number[], q: number[], r: number[]): void {
  const [px, py, qx, qy, rx, ry] = [p[0], p[1], q[0], q[1], r[0], r[1]].map((at) => at * SIDE - 0.5);
  const area = (qx - px) * (ry - py) - (rx - px) * (qy - py);
  if (area === 0) {
    return;
  }
  const top = Math.max(Math.ceil(Math.min(py, qy, ry)), 0);
  const bottom = Math.min(Math.floor(Math.max(py, qy, ry)), SIDE - 1);
  const left = Math.max(Math.ceil(Math.min(px, qx, rx)), 0);
  const right = Math.min(Math.floor(Math.max(px, qx, rx)), SIDE - 1);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const second = ((x - px) * (ry - py) - (rx - px) * (y - py)) / area;
      const third = ((qx - px) * (y - py) - (x - px) * (qy - py)) / area;
      if (second >= -0.001 && third >= -0.001 && second + third <= 1.001) {
        for (let channel = 2; channel < 6; channel++) {
          // The array rounds and limits what it is given.
          data[(y * SIDE + x) * 4 + channel - 2] =
            (p[channel] * (1 - second - third) + q[channel] * second + r[channel] * third) * 255;
        }
      }
    }
  }
}

export const MeshGradientView: WebView<
  MeshGradientViewProps,
  MeshGradientViewEvents,
  MeshGradientViewHandle
> = ({columns, colors, points, transitionMs}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<Mesh | null>(null);
  // The lists are new in every render of the app, mostly with the same content.
  const content = JSON.stringify({columns, colors, points});
  useEffect(() => {
    const element = canvas.current;
    if (element === null) {
      return;
    }
    const from = shown.current;
    const to = meshOf(JSON.parse(content) as MeshGradientViewProps);
    const show = (mesh: Mesh | null) => {
      shown.current = mesh;
      draw(element, mesh);
    };
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : (transitionMs ?? 0);
    const isSameGrid =
      from !== null && to !== null && from.columns === to.columns && from.points.length === to.points.length;
    if (duration === 0 || !isSameGrid) {
      show(to);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const part = Math.min(Math.max(now - start, 0) / duration, 1);
      show(mix(from, to, part * part * (3 - 2 * part)));
      if (part < 1) {
        frame = requestAnimationFrame(step);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [content, transitionMs]);
  return createElement('canvas', {
    ref: canvas,
    width: SIDE,
    height: SIDE,
    style: {position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: 'inherit'},
  });
};
