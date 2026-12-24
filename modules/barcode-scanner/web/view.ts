// The camera's picture in a `<video>` element that fills its parent.

import {createElement, useEffect, useRef} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {
  BarcodeFormat,
  BarcodeScannerViewEvents,
  BarcodeScannerViewHandle,
  BarcodeScannerViewProps,
  CameraFailureReason,
} from '../src';
import {finder, Sightings, toView, type Find} from './detector';

/** Milliseconds between two looks at the picture. */
const PAUSE = 100;

const UNREADABLE = 'This browser reads no barcodes, or none of these formats.';

/** What Chrome on Android adds to a camera, and TypeScript's DOM types lack. */
interface Extras {
  torch?: boolean;
  zoom?: {min: number; max: number};
}

const extrasOf = (track: MediaStreamTrack): Extras =>
  // Firefox has no `getCapabilities`.
  (track.getCapabilities?.() ?? {}) as Extras;

/** What an error of `getUserMedia` means. */
function reasonOf(error: unknown): CameraFailureReason {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'permission-denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'unavailable';
    case 'NotReadableError':
      return 'in-use';
    default:
      return 'other';
  }
}

/** Sets the light and the zoom, as far as the camera has them. */
async function adjust(track: MediaStreamTrack, torch: boolean, zoom: number): Promise<void> {
  const extras = extrasOf(track);
  const wanted: {torch?: boolean; zoom?: number} = {};
  if (extras.torch) {
    wanted.torch = torch;
  }
  if (extras.zoom) {
    wanted.zoom = Math.min(Math.max(zoom, 1, extras.zoom.min), extras.zoom.max);
  }
  if (Object.keys(wanted).length > 0) {
    // A camera that refuses keeps its picture.
    await track.applyConstraints({advanced: [wanted as MediaTrackConstraintSet]}).catch(() => {});
  }
}

export const BarcodeScannerView: WebView<
  BarcodeScannerViewProps,
  BarcodeScannerViewEvents,
  BarcodeScannerViewHandle
> = (props) => {
  const camera = props.camera ?? 'back';
  const paused = props.paused ?? false;
  const torch = props.torch ?? false;
  const zoom = Number.isFinite(props.zoom) ? (props.zoom ?? 1) : 1;
  const formats = props.formats ?? [];
  const formatKey = formats.join();

  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const find = useRef<Promise<Find | null> | null>(null);
  const sightings = useRef(new Sightings());
  // Props as the last render had them, for what started before it.
  const latest = useRef({...props, torch, zoom});
  latest.current = {...props, torch, zoom};

  useEffect(() => {
    find.current = finder(formatKey === '' ? [] : (formatKey.split(',') as BarcodeFormat[]));
  }, [formatKey]);

  useEffect(() => {
    if (track.current !== null) {
      void adjust(track.current, torch, zoom);
    }
  }, [torch, zoom]);

  useEffect(() => {
    const element = video.current;
    if (element === null || paused) return;
    // One for each time the camera runs: what an ended one was waiting for does nothing.
    let run: {stop(): void} | null = null;

    const start = () => {
      let active = true;
      let stream: MediaStream | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => {
        active = false;
        clearTimeout(timer);
        stream?.getTracks().forEach((each) => each.stop());
        track.current = null;
        element.srcObject = null;
      };
      const fail = (reason: CameraFailureReason, message: string) => {
        if (!active) return;
        stop();
        latest.current.onFailed?.({reason, message});
      };

      const look = async (mirrored: boolean) => {
        const found = await find.current;
        // The formats can change while the camera runs.
        if (!found) return fail('unavailable', UNREADABLE);
        // A frame the browser cannot read is followed by the next.
        const codes = await found(element).catch(() => []);
        if (!active) return;
        const size = {width: element.videoWidth, height: element.videoHeight};
        const shown = {width: element.clientWidth, height: element.clientHeight};
        for (const code of codes) {
          const bounds = toView(code.bounds, size, shown, mirrored);
          // The camera sees more than the view shows.
          const visible =
            bounds.x < shown.width &&
            bounds.y < shown.height &&
            bounds.x + bounds.width > 0 &&
            bounds.y + bounds.height > 0;
          if (visible && sightings.current.isNew(code, performance.now())) {
            latest.current.onScanned?.({...code, bounds});
          }
        }
        // Not in a handler's way if it paused the view.
        if (active) timer = setTimeout(() => void look(mirrored), PAUSE);
      };

      const open = async () => {
        if (navigator.mediaDevices === undefined || !(await find.current)) {
          return fail('unavailable', UNREADABLE);
        }
        if (!active) return;
        const opened = await navigator.mediaDevices.getUserMedia({
          video: {
            // A computer's camera has no side, so this is a wish.
            facingMode: {ideal: camera === 'front' ? 'user' : 'environment'},
            width: {ideal: 1920},
            height: {ideal: 1080},
          },
        });
        if (!active) {
          opened.getTracks().forEach((each) => each.stop());
          return;
        }
        stream = opened;
        const [source] = opened.getVideoTracks();
        track.current = source;
        // The user took the permission back, or unplugged the camera.
        source.addEventListener('ended', () => fail('other', 'The camera stopped.'));
        const mirrored = (source.getSettings().facingMode ?? (camera === 'front' ? 'user' : '')) === 'user';
        element.style.transform = mirrored ? 'scaleX(-1)' : '';
        element.srcObject = opened;
        await element.play();
        await adjust(source, latest.current.torch, latest.current.zoom);
        if (!active) return;
        const extras = extrasOf(source);
        latest.current.onStarted?.({hasTorch: extras.torch ?? false, maxZoom: Math.max(extras.zoom?.max ?? 1, 1)});
        await look(mirrored);
      };

      open().catch((error: unknown) => fail(reasonOf(error), String(error)));
      return {stop};
    };

    const visibilityChanged = () => {
      if (document.visibilityState === 'visible') {
        run ??= start();
      } else {
        run?.stop();
        run = null;
      }
    };
    visibilityChanged();
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged);
      run?.stop();
    };
  }, [camera, paused]);

  return createElement('video', {
    ref: video,
    muted: true,
    playsInline: true,
    style: {width: '100%', height: '100%', objectFit: 'cover', display: 'block', backgroundColor: 'black'},
  });
};
