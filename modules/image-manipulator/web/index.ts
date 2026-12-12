// The ImageManipulator module on the web: a canvas draws the smaller copy.

import {moduleError} from 'crosstive/src/web';

import type {ImageFile} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('ImageManipulator', 'ImageManipulatorError', code, fields);

/** Decodes the picture at `uri`, turned upright. */
async function read(uri: string): Promise<ImageBitmap> {
  try {
    const response = await fetch(uri);
    return await createImageBitmap(await response.blob());
  } catch {
    throw error('unreadable');
  }
}

export async function resize(uri: string, maxWidth: number, quality: number): Promise<ImageFile> {
  const picture = await read(uri);
  const scale = Math.min(1, Math.max(1, maxWidth) / picture.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const jpeg = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', Math.min(Math.max(quality, 0), 1)),
  );
  if (jpeg === null) {
    throw error('failed', {message: 'The browser could not write the picture.'});
  }
  return {uri: URL.createObjectURL(jpeg), width: canvas.width, height: canvas.height};
}
