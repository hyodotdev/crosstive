// The browser's `BarcodeDetector`, in the formats of the spec.

import type {Barcode, BarcodeBounds, BarcodeFormat} from '../src';

/** The Barcode Detection API, which TypeScript's DOM types lack. */
interface Detected {
  rawValue: string;
  format: string;
  boundingBox: DOMRectReadOnly;
}

interface Detector {
  detect(image: CanvasImageSource): Promise<Detected[]>;
}

interface DetectorClass {
  new (options: {formats: string[]}): Detector;
  getSupportedFormats(): Promise<string[]>;
}

/** What the browser calls each format. It has a name of its own for UPC-A, which is an EAN-13 here. */
const NAMES: Record<BarcodeFormat, string[]> = {
  qr: ['qr_code'],
  aztec: ['aztec'],
  'data-matrix': ['data_matrix'],
  pdf417: ['pdf417'],
  ean13: ['ean_13', 'upc_a'],
  ean8: ['ean_8'],
  'upc-e': ['upc_e'],
  code128: ['code_128'],
  code39: ['code_39'],
  code93: ['code_93'],
  itf: ['itf'],
  codabar: ['codabar'],
};

const FORMATS = Object.keys(NAMES) as BarcodeFormat[];

/** Finds codes in a picture or a video, with their places in its pixels. */
export type Find = (image: CanvasImageSource) => Promise<Barcode[]>;

const detectorClass = (): DetectorClass | undefined =>
  (globalThis as {BarcodeDetector?: DetectorClass}).BarcodeDetector;

/** The names the browser reads. A browser can have the class and read nothing. */
export async function supported(): Promise<string[]> {
  return (await detectorClass()?.getSupportedFormats()) ?? [];
}

/** What finds `formats`, every one when empty, or null when the browser reads none of them. */
export async function finder(formats: BarcodeFormat[]): Promise<Find | null> {
  const known = await supported();
  const wanted = formats.length === 0 ? FORMATS : formats;
  const names = wanted.flatMap((format) => NAMES[format]).filter((name) => known.includes(name));
  const Class = detectorClass();
  if (Class === undefined || names.length === 0) {
    return null;
  }
  const detector = new Class({formats: names});
  return async (image) => (await detector.detect(image)).flatMap(barcode);
}

function barcode({rawValue, format: name, boundingBox: box}: Detected): Barcode[] {
  const format = FORMATS.find((each) => NAMES[each].includes(name));
  if (format === undefined) {
    return [];
  }
  const value = name === 'upc_a' && rawValue.length === 12 ? `0${rawValue}` : rawValue;
  return [{value, format, bounds: {x: box.x, y: box.y, width: box.width, height: box.height}}];
}

/** Reports a code once while it stays, and again after it was gone for a second. */
export class Sightings {
  private readonly seen = new Map<string, number>();

  /** Whether the code is new at `now`, in milliseconds of a clock that never goes back. */
  isNew({format, value}: Barcode, now: number): boolean {
    for (const [key, at] of this.seen) {
      if (now - at >= 1000) {
        this.seen.delete(key);
      }
    }
    const key = `${format} ${value}`;
    const isNew = !this.seen.has(key);
    this.seen.set(key, now);
    return isNew;
  }
}

interface Box {
  width: number;
  height: number;
}

/**
 * Where a place in the video's picture is in the element, which the video covers, centered and
 * cut off at the edges, and mirrored for a camera that faces the user.
 */
export function toView(bounds: BarcodeBounds, video: Box, element: Box, mirrored: boolean): BarcodeBounds {
  const scale = Math.max(element.width / video.width, element.height / video.height);
  const width = bounds.width * scale;
  const left = bounds.x * scale + (element.width - video.width * scale) / 2;
  return {
    x: mirrored ? element.width - left - width : left,
    y: bounds.y * scale + (element.height - video.height * scale) / 2,
    width,
    height: bounds.height * scale,
  };
}
