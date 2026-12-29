// The ImagePicker module on the web: the browser's file picker, and a page
// element that crops.

import {moduleError} from 'crosstive/src/web';

import type {Aspect, Asset, PickedMedia, PickOptions} from '../src';
import {crop} from './crop';
import {videoOf} from './motionPhoto';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('ImagePicker', 'ImagePickerError', code, fields);

const ACCEPT: Record<PickedMedia, string> = {
  images: 'image/*',
  videos: 'video/*',
  'images-and-videos': 'image/*,video/*',
  'live-photos': 'image/*',
};

let busy = false;

/** One picker at a time; what fails inside becomes `failed`. */
async function exclusively<T>(work: () => Promise<T>): Promise<T> {
  if (busy) {
    throw error('busy');
  }
  busy = true;
  try {
    return await work();
  } catch (thrown) {
    throw error('failed', {message: thrown instanceof Error ? thrown.message : String(thrown)});
  } finally {
    busy = false;
  }
}

/** The files the user chose; none when they closed the picker. */
function choose(accept: string, multiple: boolean): Promise<File[]> {
  if (navigator.userActivation?.isActive === false) {
    throw new Error('A browser opens its picker only right after the user taps or presses a key.');
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

async function photo(blob: Blob, withVideo = false): Promise<Asset> {
  const picture = await createImageBitmap(blob);
  const {width, height} = picture;
  picture.close();
  const motion = withVideo ? await videoOf(blob) : null;
  return {
    uri: URL.createObjectURL(blob),
    kind: 'image',
    width,
    height,
    durationMs: null,
    videoUri: motion && URL.createObjectURL(motion),
  };
}

function video(blob: Blob): Promise<Asset> {
  return new Promise((resolve, reject) => {
    const uri = URL.createObjectURL(blob);
    const element = document.createElement('video');
    element.preload = 'metadata';
    element.onloadedmetadata = () =>
      resolve({
        uri,
        kind: 'video',
        width: element.videoWidth,
        height: element.videoHeight,
        durationMs: Number.isFinite(element.duration) ? element.duration * 1000 : null,
        videoUri: null,
      });
    element.onerror = () => {
      URL.revokeObjectURL(uri);
      reject(new Error('The browser cannot play this video.'));
    };
    element.src = uri;
  });
}

export function pick(options: PickOptions): Promise<Asset[]> {
  const media = options.media ?? 'images';
  const limit = options.limit ?? 1;
  return exclusively(async () => {
    const files = await choose(ACCEPT[media], limit !== 1);
    const chosen = limit === 0 ? files : files.slice(0, limit);
    return Promise.all(
      chosen.map((file) =>
        file.type.startsWith('video/') ? video(file) : photo(file, media === 'live-photos'),
      ),
    );
  });
}

export function pickCropped(aspect: Aspect): Promise<Asset | null> {
  return exclusively(async () => {
    const [file] = await choose(ACCEPT.images, false);
    if (file === undefined) {
      return null;
    }
    const ratio = Math.max(1, aspect.width) / Math.max(1, aspect.height);
    const cropped = await crop(await createImageBitmap(file), ratio);
    return cropped === null ? null : photo(cropped);
  });
}
