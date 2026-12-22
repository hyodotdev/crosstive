// Draws markers with their names, so that they look the same in every style of
// a map. The place of a marker is in the middle of its picture.

import type {MapMarker} from '../src';

export const RED = '#ff3b30';
const NAME = 'bold 12px system-ui, sans-serif';

interface Box {
  width: number;
  height: number;
  /** The middle of the picture, under the place of the marker. */
  middle: number;
}

/** How tall each picture is for its width, once it is loaded. */
const shapes = new Map<string, number>();

/** Where the marker is drawn: a pin ends on its place, and a picture has its middle there. */
function box({imageUri, imageWidth}: MapMarker): Box {
  if (!imageUri) {
    return {width: 26, height: 36, middle: -18};
  }
  const width = Math.min(Math.max(imageWidth ?? 40, 1), 512);
  return {width, height: width * (shapes.get(imageUri) ?? 1), middle: 0};
}

/** Whether a finger `x` and `y` from the marker's place is on its picture. */
export function touches(marker: MapMarker, x: number, y: number): boolean {
  const {width, height, middle} = box(marker);
  // At least as large as a finger.
  return Math.abs(x) <= Math.max(width / 2, 22) && Math.abs(y - middle) <= Math.max(height / 2, 22);
}

/** The pin of the marker, or `picture` in its place, over its name. */
export function drawMarker(marker: MapMarker, dark: boolean, picture?: HTMLImageElement): ImageData {
  if (picture && marker.imageUri) {
    shapes.set(marker.imageUri, picture.naturalHeight / picture.naturalWidth);
  }
  const {width, height, middle} = box(marker);
  const {title} = marker;
  const bottom = middle + height / 2;
  const below = bottom + (title ? 20 : 0);
  const nameWidth = title ? widthOf(title) + 6 : 0;
  return draw(Math.max(width, nameWidth) / 2 + 1, Math.max(height / 2 - middle, below) + 1, (pen) => {
    if (picture) {
      pen.drawImage(picture, -width / 2, middle - height / 2, width, height);
    } else if (!marker.imageUri) {
      drawPin(pen, marker.color ?? RED);
    }
    if (title) {
      pen.font = NAME;
      pen.textAlign = 'center';
      pen.textBaseline = 'top';
      pen.lineJoin = 'round';
      pen.lineWidth = 3;
      pen.strokeStyle = dark ? '#1c1c1e' : '#fff';
      pen.fillStyle = dark ? '#fff' : '#1c1c1e';
      pen.strokeText(title, 0, bottom + 4);
      pen.fillText(title, 0, bottom + 4);
    }
  });
}

/** A circle with the number of markers in it. */
export function drawGroup(count: string, back: string): ImageData {
  return draw(20, 20, (pen) => {
    for (const [radius, color] of [[20, '#fff'], [18, back]] as const) {
      pen.fillStyle = color;
      pen.beginPath();
      pen.arc(0, 0, radius, 0, 2 * Math.PI);
      pen.fill();
    }
    pen.fillStyle = '#fff';
    pen.font = NAME;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(count, 0, 0);
  });
}

function drawPin(pen: CanvasRenderingContext2D, color: string): void {
  const radius = 12;
  const middle = -23;
  pen.beginPath();
  pen.arc(0, middle, radius, (150 * Math.PI) / 180, (30 * Math.PI) / 180);
  pen.quadraticCurveTo(radius * 0.35, middle + radius * 1.25, 0, 0);
  pen.quadraticCurveTo(-radius * 0.35, middle + radius * 1.25, -radius * 0.866, middle + radius / 2);
  pen.closePath();
  pen.fillStyle = color;
  pen.fill();
  pen.strokeStyle = '#fff';
  pen.stroke();
  pen.fillStyle = '#fff';
  pen.beginPath();
  pen.arc(0, middle, radius * 0.4, 0, 2 * Math.PI);
  pen.fill();
}

/** How many pixels of a picture make one of the page. */
export const pixelRatio = (): number => Math.max(1, Math.ceil(globalThis.devicePixelRatio));

/** A picture that reaches `halfWidth` and `halfHeight` from its middle, where `run` has its origin. */
function draw(
  halfWidth: number,
  halfHeight: number,
  run: (pen: CanvasRenderingContext2D) => void,
): ImageData {
  const ratio = pixelRatio();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(halfWidth) * 2 * ratio;
  canvas.height = Math.ceil(halfHeight) * 2 * ratio;
  const pen = context(canvas);
  pen.translate(canvas.width / 2, canvas.height / 2);
  pen.scale(ratio, ratio);
  run(pen);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

function widthOf(name: string): number {
  const pen = context(document.createElement('canvas'));
  pen.font = NAME;
  return pen.measureText(name).width;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const pen = canvas.getContext('2d');
  if (!pen) {
    throw new Error('The browser has no 2D canvas.');
  }
  return pen;
}

/** The picture at `uri`, or `null` when there is none this page may read. */
export async function loadPicture(uri: string): Promise<HTMLImageElement | null> {
  const picture = new Image();
  // Without it the canvas could not be read back.
  picture.crossOrigin = 'anonymous';
  picture.src = uri;
  try {
    await picture.decode();
    return picture;
  } catch {
    return null;
  }
}
