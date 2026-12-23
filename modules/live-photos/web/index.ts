// The LivePhotoView on the web: an `<img>` over a `<video>`, which plays while pressed.

import {createElement, useEffect, useImperativeHandle, useRef, useState} from 'react';
import type {PointerEvent} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {LivePhotoViewEvents, LivePhotoViewHandle, LivePhotoViewProps} from '../src';

/** How long a press takes to count, as on phones. */
const PRESS_MS = 300;

const layer = {position: 'absolute', inset: 0, width: '100%', height: '100%'} as const;

/** One photo that plays its video. */
export const LivePhotoView: WebView<LivePhotoViewProps, LivePhotoViewEvents, LivePhotoViewHandle> = (
  props,
) => {
  const {ref, photoUri, videoUri} = props;
  const video = useRef<HTMLVideoElement>(null);
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const parts = useRef({photo: false, video: false});
  const [isPlaying, setIsPlaying] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  const play = () => {
    // Refused when the file cannot play, which `onError` tells.
    video.current?.play().catch(() => {});
  };
  const stop = () => {
    clearTimeout(press.current);
    const element = video.current;
    if (!element || element.paused) return;
    element.pause();
    element.currentTime = 0;
  };
  useImperativeHandle(ref, () => ({play, stop}), []);

  useEffect(() => {
    parts.current = {photo: false, video: false};
    return stop;
  }, [photoUri, videoUri]);

  const arrived = (part: 'photo' | 'video') => {
    if (parts.current[part]) return;
    parts.current[part] = true;
    if (parts.current.photo && parts.current.video) latest.current.onLoaded?.();
  };
  const failed = (reason: 'not-found' | 'unreadable') => latest.current.onFailed?.({reason});

  const objectFit = props.fit ?? 'contain';
  return createElement(
    'div',
    {
      style: {...layer, overflow: 'hidden', touchAction: 'pan-y', WebkitTouchCallout: 'none', userSelect: 'none'},
      onContextMenu: (event: PointerEvent) => event.preventDefault(),
      onPointerDown: () => {
        if (latest.current.playsOnPress !== false) press.current = setTimeout(play, PRESS_MS);
      },
      onPointerUp: stop,
      onPointerLeave: stop,
      onPointerCancel: stop,
    },
    createElement('video', {
      ref: video,
      src: videoUri,
      muted: props.muted === true,
      playsInline: true,
      preload: 'auto',
      style: {...layer, objectFit},
      onLoadedData: () => arrived('video'),
      onPlaying: () => {
        setIsPlaying(true);
        latest.current.onStarted?.();
      },
      onPause: () => {
        setIsPlaying(false);
        latest.current.onEnded?.();
      },
      onEnded: () => {
        if (video.current) video.current.currentTime = 0;
      },
      onError: () => failed(video.current?.error?.code === 4 ? 'not-found' : 'unreadable'),
    }),
    createElement('img', {
      src: photoUri,
      alt: '',
      draggable: false,
      style: {...layer, objectFit, opacity: isPlaying ? 0 : 1, transition: 'opacity 150ms'},
      onLoad: () => arrived('photo'),
      onError: () => failed('not-found'),
    }),
  );
};
