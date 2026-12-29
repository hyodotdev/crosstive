// The Video view on the web: a `<video>` element. HLS plays through hls.js when the app puts
// it on `globalThis.Hls`, and otherwise where the browser has it.

import {createElement, useEffect, useImperativeHandle, useRef} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {VideoEvents, VideoHandle, VideoKind, VideoProps, VideoState} from '../src';

/** The part of hls.js this module uses. The app installs and loads it. */
interface Hls {
  loadSource(url: string): void;
  attachMedia(media: HTMLMediaElement): void;
  on(event: string, listener: (event: string, data: {fatal?: boolean; details?: string}) => void): void;
  destroy(): void;
}

interface HlsClass {
  new (config: {xhrSetup?: (xhr: XMLHttpRequest, url: string) => void}): Hls;
  isSupported(): boolean;
}

/** What Safari on iPhone has instead of the Fullscreen API on a video. */
interface WebKitVideo extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
}

/** What one source has done so far. A new source starts a new one. */
interface Playback {
  ready: boolean;
  loadSent: boolean;
  pendingSeek: number | null;
  seeking: boolean;
}

/** In milliseconds, or `null` for a live stream. */
const lengthOf = ({duration}: HTMLMediaElement) => (Number.isFinite(duration) ? duration * 1000 : null);

/** What a URL holds, told from the ending of its path. */
function kindOf(source: string): VideoKind {
  const path = source.split(/[?#]/)[0].toLowerCase();
  if (path.endsWith('.m3u8') || path.endsWith('.m3u')) return 'hls';
  return path.endsWith('.mpd') ? 'dash' : 'file';
}

const FITS = {contain: 'contain', cover: 'cover', fill: 'fill'} as const;

/** The video in the browser's one set of controls: the one that started last. */
let controlled: HTMLVideoElement | null = null;

/** A video in a `<video>` element that fills its parent. */
export const Video: WebView<VideoProps, VideoEvents, VideoHandle> = (props) => {
  const {ref, source = null, poster = null, contentFit = null, kind = null} = props;
  const paused = props.paused ?? false;
  const muted = props.muted ?? false;
  const volume = Math.min(Math.max(props.volume ?? 1, 0), 1);
  // Normal speed unless `rate` is a speed: a browser throws for a negative one.
  const rate = Math.max(props.rate ?? 1, 0) || 1;
  const interval = props.progressIntervalMs ?? 250;
  const pictureInPicture = props.pictureInPicture ?? false;
  const headers = props.headers ?? null;
  const headerKey = headers === null ? '' : JSON.stringify(headers);

  const video = useRef<WebKitVideo>(null);
  // Handlers and props as the last render had them, for listeners added once.
  const latest = useRef(props);
  latest.current = props;
  // False once the view is removed, so nothing is reported after that.
  const mounted = useRef(false);
  const emit = (): Partial<VideoEvents> => (mounted.current ? latest.current : {});
  const playback = useRef<Playback>({ready: false, loadSent: false, pendingSeek: null, seeking: false});
  const state = useRef<VideoState>('idle');
  const fullscreen = useRef(false);
  const pausedForHidden = useRef(false);

  const report = (next: VideoState) => {
    if (state.current === next) return;
    state.current = next;
    emit().onStateChanged?.({state: next});
  };

  /** Whether the tab is hidden and the video may not play there. */
  const mustWait = () =>
    document.hidden && latest.current.playsInBackground !== true && document.pictureInPictureElement !== video.current;

  // A browser may refuse to start sound the user did not ask for.
  const play = () => {
    if (mustWait()) {
      // It plays once the tab shows.
      pausedForHidden.current = true;
      return;
    }
    video.current?.play().catch(() => {
      if (video.current?.paused) report('paused');
    });
  };

  // Media events, for the life of the element.
  useEffect(() => {
    const element = video.current;
    if (element === null) return;
    mounted.current = true;
    const on = () => latest.current;
    const positionMs = () => element.currentTime * 1000;
    const listeners: [EventTarget, string, () => void][] = [
      [
        element,
        'loadedmetadata',
        () => {
          const current = playback.current;
          current.ready = true;
          const seek = current.pendingSeek;
          current.pendingSeek = null;
          if (seek !== null) {
            current.seeking = true;
            element.currentTime = seek / 1000;
          } else if ((on().startPositionMs ?? 0) > 0) {
            element.currentTime = (on().startPositionMs ?? 0) / 1000;
          }
          if (!current.loadSent) {
            current.loadSent = true;
            on().onLoaded?.({
              durationMs: lengthOf(element),
              width: element.videoWidth,
              height: element.videoHeight,
              live: element.duration === Infinity,
            });
          }
        },
      ],
      [element, 'canplay', () => element.paused && state.current === 'idle' && report('paused')],
      [element, 'playing', () => report('playing')],
      [element, 'waiting', () => report(playback.current.ready ? 'buffering' : 'idle')],
      [element, 'pause', () => !element.ended && playback.current.ready && report('paused')],
      [
        element,
        'ended',
        () => {
          report('ended');
          on().onEnded?.({positionMs: positionMs()});
        },
      ],
      [
        element,
        'seeked',
        () => {
          const current = playback.current;
          // Only the last of several quick seeks reports: a new one gives up the one before.
          if (!current.seeking || element.seeking) return;
          current.seeking = false;
          on().onSeeked?.({positionMs: positionMs()});
        },
      ],
      [element, 'emptied', () => report('idle')],
      [
        element,
        'error',
        () => {
          report('idle');
          on().onFailed?.({message: element.error?.message || `The browser cannot load or play ${element.currentSrc}.`});
        },
      ],
      [element, 'enterpictureinpicture', () => on().onPictureInPictureChanged?.({active: true})],
      [element, 'leavepictureinpicture', () => on().onPictureInPictureChanged?.({active: false})],
      [element, 'webkitbeginfullscreen', () => setFullscreen(true)],
      [element, 'webkitendfullscreen', () => setFullscreen(false)],
      [document, 'fullscreenchange', () => setFullscreen(document.fullscreenElement === element)],
      [
        document,
        'visibilitychange',
        () => {
          if (mustWait() && !element.paused) {
            pausedForHidden.current = true;
            element.pause();
          } else if (!document.hidden && pausedForHidden.current) {
            pausedForHidden.current = false;
            play();
          }
        },
      ],
    ];
    function setFullscreen(next: boolean) {
      if (fullscreen.current === next) return;
      fullscreen.current = next;
      emit().onFullscreenChanged?.({fullscreen: next});
    }
    for (const [target, name, listener] of listeners) target.addEventListener(name, listener);
    return () => {
      for (const [target, name, listener] of listeners) target.removeEventListener(name, listener);
      mounted.current = false;
      if (document.pictureInPictureElement === element) document.exitPictureInPicture().catch(() => {});
      if (document.fullscreenElement === element) document.exitFullscreen().catch(() => {});
      element.pause();
    };
  }, []);

  // Before the source plays: a browser that refuses sound looks at `muted` right then.
  useEffect(() => {
    const element = video.current;
    if (element === null) return;
    element.muted = muted;
    element.volume = volume;
    element.disablePictureInPicture = !pictureInPicture;
  }, [muted, volume, pictureInPicture]);

  // A speed the user chose in the controls stays until `rate` or the source changes.
  useEffect(() => {
    const element = video.current;
    if (element === null) return;
    element.defaultPlaybackRate = rate;
    element.playbackRate = rate;
  }, [rate]);

  // A new source starts over.
  useEffect(() => {
    const element = video.current;
    if (element === null) return;
    playback.current = {ready: false, loadSent: false, pendingSeek: null, seeking: false};
    pausedForHidden.current = false;
    report('idle');
    // The old source stops before the new one, or nothing, takes its place.
    element.removeAttribute('src');
    element.load();
    if (source === null) return;
    const sent = headers ?? {};
    const Hls = (globalThis as {Hls?: HlsClass}).Hls;
    const type = kind ?? kindOf(source);
    if (type === 'dash' && element.canPlayType('application/dash+xml') === '') {
      emit().onFailed?.({message: `This browser cannot play DASH; use an HLS stream or a file: ${source}`});
      return;
    }
    const stream = type === 'hls';
    // First, because a browser that plays HLS itself sends no headers.
    const Player = stream && Hls?.isSupported() ? Hls : null;
    if (stream && Player === null && element.canPlayType('application/vnd.apple.mpegurl') === '') {
      emit().onFailed?.({message: `This browser plays HLS only through hls.js on globalThis.Hls: ${source}`});
      return;
    }
    let hls: Hls | null = null;
    let blob: string | null = null;
    const abort = new AbortController();
    if (Player !== null) {
      hls = new Player({
        xhrSetup: (xhr) => {
          for (const [name, value] of Object.entries(sent)) xhr.setRequestHeader(name, value);
        },
      });
      hls.on('hlsError', (_, data) => {
        if (data.fatal) emit().onFailed?.({message: `The stream cannot be played (${data.details}).`});
      });
      hls.loadSource(source);
      hls.attachMedia(element);
    } else if (Object.keys(sent).length > 0 && !stream) {
      // A `<video>` sends no headers, so the file is fetched whole with them.
      fetch(source, {headers: sent, signal: abort.signal})
        .then((response) => {
          if (!response.ok) throw new Error(`The server answered ${response.status} for ${source}.`);
          return response.blob();
        })
        .then((body) => {
          blob = URL.createObjectURL(body);
          element.src = blob;
        })
        .catch((error: unknown) => {
          if (!abort.signal.aborted) emit().onFailed?.({message: String(error)});
        });
    } else {
      element.src = source;
    }
    if (latest.current.paused !== true) play();
    return () => {
      abort.abort();
      hls?.destroy();
      if (blob !== null) URL.revokeObjectURL(blob);
    };
    // `headerKey` stands for `headers`, which may be a new object with the same entries.
  }, [source, headerKey, kind]);

  // A pause the user made with the controls stays until `paused` itself changes.
  const firstPaused = useRef(true);
  useEffect(() => {
    if (firstPaused.current) {
      firstPaused.current = false;
      return;
    }
    pausedForHidden.current = false;
    if (paused) video.current?.pause();
    else play();
  }, [paused]);

  // `progressed` on its own clock: `timeupdate` comes only every 250 ms or so.
  useEffect(() => {
    if (interval <= 0) return;
    const timer = setInterval(() => {
      const element = video.current;
      if (element === null || state.current !== 'playing') return;
      const {buffered, currentTime} = element;
      let end = currentTime;
      for (let index = 0; index < buffered.length; index += 1) {
        if (buffered.start(index) <= currentTime && currentTime <= buffered.end(index)) end = buffered.end(index);
      }
      emit().onProgressed?.({
        positionMs: currentTime * 1000,
        bufferedMs: end * 1000,
        durationMs: lengthOf(element),
      });
    }, interval);
    return () => clearInterval(timer);
  }, [interval]);

  // The Screen Wake Lock API keeps the screen on while the video plays.
  const keepsAwake = props.keepsAwake ?? true;
  useEffect(() => {
    const element = video.current;
    if (element === null || !keepsAwake || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let wanted = false;
    const sync = () => {
      wanted = !element.paused && !element.ended && !document.hidden;
      if (wanted && lock === null) {
        navigator.wakeLock
          .request('screen')
          .then((sentinel) => {
            if (wanted && lock === null) lock = sentinel;
            else sentinel.release().catch(() => {});
          })
          .catch(() => {});
      } else if (!wanted && lock !== null) {
        lock.release().catch(() => {});
        lock = null;
      }
    };
    const events = ['playing', 'pause', 'ended', 'emptied'];
    for (const name of events) element.addEventListener(name, sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      for (const name of events) element.removeEventListener(name, sync);
      document.removeEventListener('visibilitychange', sync);
      wanted = false;
      lock?.release().catch(() => {});
    };
  }, [keepsAwake]);

  // The browser's controls: on the keyboard, on the lock screen, and on a headset.
  const details = (props.playsInBackground === true && props.nowPlaying) || null;
  const detailsKey = details === null ? '' : JSON.stringify(details);
  // Whether this video had the controls when the effect below ran again.
  const hadControls = useRef(false);
  useEffect(() => {
    const element = video.current;
    const keeps = hadControls.current;
    hadControls.current = false;
    if (element === null || details === null || !('mediaSession' in navigator)) return;
    const {mediaSession} = navigator;
    // `playing` also follows a wait for the network, which is no start.
    let starting = state.current !== 'playing';
    const skip = (details.skipMs ?? 0) / 1000;
    const move = (seconds: number) => {
      element.currentTime = Math.max(0, element.currentTime + seconds);
    };
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ['play', () => play()],
      ['pause', () => element.pause()],
      ['seekto', ({seekTime}) => seekTime != null && move(seekTime - element.currentTime)],
      ['seekbackward', skip > 0 ? () => move(-skip) : null],
      ['seekforward', skip > 0 ? () => move(skip) : null],
    ];
    const handle = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        mediaSession.setActionHandler(action, handler);
      } catch {
        // A browser without this button.
      }
    };
    const sync = (event?: Event) => {
      const playing = !element.paused && !element.ended;
      const starts = starting && event?.type === 'playing';
      starting = !playing || (starting && !starts);
      if (controlled !== element) {
        // New details keep the controls, also while the video is paused.
        const kept = keeps && event === undefined;
        if (!starts && !((playing || kept) && controlled === null)) return;
        controlled = element;
        for (const [action, handler] of handlers) handle(action, handler);
        mediaSession.metadata = new MediaMetadata({
          title: details.title,
          artist: details.artist ?? '',
          album: details.album ?? '',
          artwork: details.artworkUri ? [{src: details.artworkUri}] : [],
        });
      }
      mediaSession.playbackState = playing ? 'playing' : 'paused';
      const {duration, currentTime, playbackRate} = element;
      mediaSession.setPositionState?.(
        Number.isFinite(duration)
          ? {duration, position: Math.min(currentTime, duration), playbackRate}
          : undefined,
      );
    };
    const events = ['playing', 'pause', 'ended', 'seeked', 'ratechange'];
    for (const name of events) element.addEventListener(name, sync);
    sync();
    return () => {
      for (const name of events) element.removeEventListener(name, sync);
      if (controlled !== element) return;
      controlled = null;
      hadControls.current = true;
      for (const [action] of handlers) handle(action, null);
      mediaSession.metadata = null;
      mediaSession.playbackState = 'none';
    };
    // `detailsKey` stands for `details`, which may be a new object with the same entries.
  }, [detailsKey, source]);

  useImperativeHandle(
    ref,
    () => ({
      seekTo(positionMs) {
        const element = video.current;
        if (element === null) return;
        const current = playback.current;
        if (!current.ready) {
          current.pendingSeek = positionMs;
          return;
        }
        const resume = element.ended;
        current.seeking = true;
        element.currentTime = Math.max(0, positionMs / 1000);
        if (resume && latest.current.paused !== true) play();
      },
      enterFullscreen() {
        const element = video.current;
        if (element === null || fullscreen.current) return;
        if (element.requestFullscreen) element.requestFullscreen().catch(() => {});
        else element.webkitEnterFullscreen?.();
      },
      exitFullscreen() {
        const element = video.current;
        if (element === null || !fullscreen.current) return;
        if (document.fullscreenElement === element) document.exitFullscreen().catch(() => {});
        else element.webkitExitFullscreen?.();
      },
      enterPictureInPicture() {
        const element = video.current;
        if (element === null || latest.current.pictureInPicture !== true || !document.pictureInPictureEnabled) return;
        element.requestPictureInPicture().catch(() => {});
      },
    }),
    [],
  );

  return createElement('video', {
    ref: video,
    playsInline: true,
    preload: 'auto',
    controls: props.controls ?? false,
    loop: props.repeats ?? false,
    poster: poster ?? undefined,
    style: {
      display: 'block',
      width: '100%',
      height: '100%',
      backgroundColor: 'black',
      objectFit: FITS[contentFit ?? 'contain'],
    },
  });
};
