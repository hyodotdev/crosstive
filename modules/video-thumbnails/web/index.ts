// The VideoThumbnails module on the web: a video element seeks, a canvas draws the frame.

import {moduleError} from 'crosstive/src/web';

import type {Thumbnail, ThumbnailOptions} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('VideoThumbnails', 'VideoThumbnailsError', code, fields);

/** Resolves when the video fires `event`, and rejects with `unreadable` when it fails first. */
function once(video: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    video.addEventListener(event, () => resolve(), {once: true});
    video.addEventListener('error', () => reject(error('unreadable')), {once: true});
  });
}

export async function generate(uri: string, options: ThumbnailOptions): Promise<Thumbnail> {
  const video = document.createElement('video');
  // Without it a frame of another site's video could not be read back from the canvas.
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    const loaded = once(video, 'loadedmetadata');
    video.src = uri;
    video.load();
    await loaded;
    const position = options.positionMs ?? 0;
    const seconds = Number.isFinite(position) ? Math.max(position, 0) / 1000 : 0;
    // An iPhone loads no picture until something seeks.
    const sought = once(video, 'seeked');
    video.currentTime = Math.min(seconds, video.duration || seconds);
    await sought;
    // A file with sound only has no size.
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      throw error('unreadable');
    }
    const longest = Math.max(video.videoWidth, video.videoHeight);
    const scale = Math.min(1, Math.max(options.maxSize ?? longest, 1) / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const quality = Math.min(Math.max(options.quality ?? 0.8, 0), 1);
    const jpeg = await new Promise<Blob | null>((resolve, reject) => {
      try {
        canvas.toBlob(resolve, 'image/jpeg', quality);
      } catch {
        // The browser refuses to read a canvas that holds another site's frame.
        reject(error('unreadable'));
      }
    });
    if (jpeg === null) {
      throw error('failed', {message: 'The browser could not write the picture.'});
    }
    return {uri: URL.createObjectURL(jpeg), width: canvas.width, height: canvas.height};
  } finally {
    // Stops the download of a video that is no longer needed.
    video.removeAttribute('src');
    video.load();
  }
}
