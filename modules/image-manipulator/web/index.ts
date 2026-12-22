// The ImageManipulator module on the web: a canvas draws the copy.

import {moduleError} from 'crosstive/src/web';

import type {EditOptions, EditStep, ImageFile, ImageFormat} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('ImageManipulator', 'ImageManipulatorError', code, fields);

const LONGEST_SIDE = 16384;

type Picture = ImageBitmap | HTMLCanvasElement;

/** Decodes the picture at `uri`, turned upright. */
async function read(uri: string): Promise<ImageBitmap> {
  try {
    const response = await fetch(uri);
    return await createImageBitmap(await response.blob());
  } catch {
    throw error('unreadable');
  }
}

/** A canvas of this size with what `work` draws on it. */
function draw(
  width: number,
  height: number,
  work: (context: CanvasRenderingContext2D) => void,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  work(context);
  return canvas;
}

const resized = (picture: Picture, width: number, height: number) =>
  draw(width, height, (context) => context.drawImage(picture, 0, 0, width, height));

async function write(picture: Picture, format: ImageFormat, quality: number): Promise<ImageFile> {
  const {width, height} = picture;
  const canvas = draw(width, height, (context) => {
    if (format === 'jpeg') {
      // A JPEG has no transparency, and the browser would make it black.
      context.fillStyle = 'white';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(picture, 0, 0);
  });
  const type = `image/${format}`;
  const file = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, Math.min(Math.max(quality, 0), 1)),
  );
  if (file === null) {
    throw error('failed', {message: 'The browser could not write the picture.'});
  }
  // Safari writes a PNG when it does not know the format.
  if (file.type !== type) {
    throw error('unsupported-format');
  }
  return {uri: URL.createObjectURL(file), width, height};
}

export async function resize(uri: string, maxWidth: number, quality: number): Promise<ImageFile> {
  const picture = await read(uri);
  const scale = Math.min(1, Math.max(1, maxWidth) / picture.width);
  const height = Math.max(1, Math.round(picture.height * scale));
  return write(resized(picture, Math.round(picture.width * scale), height), 'jpeg', quality);
}

function apply(step: EditStep, picture: Picture, number: number): Picture {
  const invalid = (reason: string) =>
    error('invalid-step', {message: `Step ${number}: ${reason}`});
  const {width, height} = picture;
  switch (step.type) {
    case 'crop': {
      if (step.width === 0 || step.height === 0) {
        throw invalid('the part has no pixels.');
      }
      if (step.x + step.width > width || step.y + step.height > height) {
        throw invalid(`the part is outside of the picture, which is ${width} x ${height}.`);
      }
      return draw(step.width, step.height, (context) =>
        context.drawImage(picture, -step.x, -step.y),
      );
    }
    case 'rotate': {
      if (!Number.isFinite(step.degrees)) {
        throw invalid('`degrees` is not a number.');
      }
      const angle = ((step.degrees % 360) * Math.PI) / 180;
      const [sin, cos] = [Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle))];
      // A quarter turn has a sine that is a little off 0 or 1, which rounding hides.
      const newWidth = Math.round(width * cos + height * sin);
      const newHeight = Math.round(width * sin + height * cos);
      return draw(newWidth, newHeight, (context) => {
        context.translate(newWidth / 2, newHeight / 2);
        context.rotate(angle);
        context.drawImage(picture, -width / 2, -height / 2);
      });
    }
    case 'flip':
      return draw(width, height, (context) => {
        if (step.direction === 'horizontal') {
          context.setTransform(-1, 0, 0, 1, width, 0);
        } else {
          context.setTransform(1, 0, 0, -1, 0, height);
        }
        context.drawImage(picture, 0, 0);
      });
    case 'resize': {
      if (step.width == null && step.height == null) {
        throw invalid('a resize needs a `width` or a `height`.');
      }
      const newWidth =
        step.width ?? Math.max(1, Math.round((width * (step.height ?? 0)) / height));
      const newHeight =
        step.height ?? Math.max(1, Math.round((height * (step.width ?? 0)) / width));
      const fits = (side: number) => side >= 1 && side <= LONGEST_SIDE;
      if (!fits(newWidth) || !fits(newHeight)) {
        throw invalid(`a side must be from 1 to ${LONGEST_SIDE} pixels.`);
      }
      return resized(picture, newWidth, newHeight);
    }
  }
}

export async function edit(
  uri: string,
  steps: EditStep[],
  options: EditOptions,
): Promise<ImageFile> {
  const picture: Picture = await read(uri);
  const edited = steps.reduce<Picture>(
    (result, step, index) => apply(step, result, index + 1),
    picture,
  );
  return write(edited, options.format ?? 'jpeg', options.quality ?? 0.8);
}
