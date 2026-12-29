// The LivePhotoView on the web: an `<img>` over a `<video>`, which plays while pressed.

import {createElement, useImperativeHandle, useLayoutEffect, useRef, useState} from 'react';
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
  /** Whether the user or the app wants it to play. */
  const wanted = useRef(false);
  /** Whether `onStarted` was sent without its end. */
  const hasStarted = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  const play = () => {
    const element = video.current;
    if (!element?.paused) return;
    wanted.current = true;
    element.muted = latest.current.muted === true;
    element.play().catch((error: unknown) => {
      // `onError` tells about a file that cannot play. A browser can also refuse the sound, for
      // example before the user has tapped the page.
      const isRefused = error instanceof DOMException && error.name === 'NotAllowedError';
      if (!isRefused || !wanted.current || element.muted) return;
      element.muted = true;
      element.play().catch(() => {});
    });
  };
  const ended = () => {
    setIsPlaying(false);
    if (!hasStarted.current) return;
    hasStarted.current = false;
    latest.current.onEnded?.();
  };
  const stop = () => {
    wanted.current = false;
    clearTimeout(press.current);
    const element = video.current;
    if (!element || element.paused) return;
    element.pause();
    element.currentTime = 0;
  };
  // A pointer that only passes over the photo ends nothing.
  const release = () => {
    if (press.current === undefined) return;
    stop();
    press.current = undefined;
  };
  useImperativeHandle(ref, () => ({play, stop}), []);

  // Before the browser can report that a file it has kept is there.
  useLayoutEffect(() => {
    parts.current = {photo: false, video: false};
    return () => {
      stop();
      // A new file ends the old video without a `pause` event.
      ended();
    };
  }, [photoUri, videoUri]);

  const arrived = (part: 'photo' | 'video') => {
    if (parts.current[part]) return;
    parts.current[part] = true;
    if (parts.current.photo && parts.current.video) latest.current.onLoaded?.();
  };
  const failed = (reason: 'not-found' | 'unreadable') => latest.current.onFailed?.({reason});

  const objectFit = props.contentFit ?? 'contain';
  return createElement(
    'div',
    {
      style: {...layer, overflow: 'hidden', touchAction: 'pan-y', WebkitTouchCallout: 'none', userSelect: 'none'},
      onContextMenu: (event: PointerEvent) => event.preventDefault(),
      onPointerDown: () => {
        if (latest.current.playsOnPress !== false) press.current = setTimeout(play, PRESS_MS);
      },
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
    },
    createElement('video', {
      ref: video,
      src: videoUri,
      muted: props.muted === true,
      playsInline: true,
      preload: 'auto',
      style: {...layer, objectFit},
      // An iPhone loads no picture of the video before it plays.
      onLoadedMetadata: () => arrived('video'),
      onPlaying: () => {
        setIsPlaying(true);
        // Also comes after each wait for data.
        if (hasStarted.current) return;
        hasStarted.current = true;
        latest.current.onStarted?.();
      },
      onPause: ended,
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
