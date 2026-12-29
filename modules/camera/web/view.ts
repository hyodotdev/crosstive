// The camera's picture in a `<video>` element that fills its parent.

import {createElement, useEffect, useRef, useState} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {
  CameraFailureReason,
  CameraMode,
  CameraSide,
  CameraViewEvents,
  CameraViewHandle,
  CameraViewProps,
  VideoQuality,
} from '../src';

/** What Chrome on Android adds to a camera, and TypeScript's DOM types lack. */
interface Extras {
  torch?: boolean;
  zoom?: {min: number; max: number};
  exposureCompensation?: {min: number; max: number};
}

/** The camera that shows its picture, which the module's members act on. */
export interface Running {
  element: HTMLVideoElement;
  stream: MediaStream;
  /** Whether its photos are mirrored. */
  mirrored(): boolean;
  /** From `0` to `1`. */
  photoQuality(): number;
  records: boolean;
  /** Called when the camera stops. */
  onStop: (() => void) | null;
  /** While it records, a change of the camera waits. */
  setRecording(isRecording: boolean): void;
}

let current: Running | null = null;
export const running = (): Running | null => current;

const LINES: Record<VideoQuality, number> = {sd: 480, hd: 720, fhd: 1080, uhd: 2160};

const extrasOf = (track: MediaStreamTrack): Extras =>
  // Firefox has no `getCapabilities`.
  (track.getCapabilities?.() ?? {}) as Extras;

const within = (value: number, range: {min: number; max: number}): number =>
  Math.min(Math.max(value, range.min), range.max);

/** What an error of `getUserMedia` means. */
function reasonOf(error: unknown): CameraFailureReason {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'permission-denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'unavailable';
    case 'NotReadableError':
      return 'busy';
    default:
      return 'failed';
  }
}

/** Sets the light, the zoom, and the exposure, as far as the camera has them. */
async function adjust(track: MediaStreamTrack, props: CameraViewProps): Promise<void> {
  const extras = extrasOf(track);
  const finite = (value: number | null | undefined, otherwise: number) =>
    value != null && Number.isFinite(value) ? value : otherwise;
  const wanted: Record<string, unknown> = {};
  if (extras.torch) {
    wanted.torch = props.torch ?? false;
  }
  if (extras.zoom) {
    wanted.zoom = within(finite(props.zoom, 1), extras.zoom);
  }
  if (extras.exposureCompensation) {
    wanted.exposureCompensation = within(finite(props.exposure, 0), extras.exposureCompensation);
  }
  if (Object.keys(wanted).length > 0) {
    // A camera that refuses keeps its picture.
    await track.applyConstraints({advanced: [wanted as MediaTrackConstraintSet]}).catch(() => {});
  }
}

/** What the camera is opened for. A change of anything else keeps it open. */
interface Setup {
  side: CameraSide;
  cameraId: string | null;
  mode: CameraMode;
  lines: number;
}

function setupOf({side, cameraId, mode, videoQuality}: CameraViewProps): Setup {
  return {
    side: side ?? 'back',
    cameraId: cameraId ?? null,
    mode: mode ?? 'photo',
    // A photo is as large as the picture the camera sends.
    lines: mode === 'video' ? LINES[videoQuality ?? 'fhd'] : LINES.uhd,
  };
}

export const CameraView: WebView<CameraViewProps, CameraViewEvents, CameraViewHandle> = (props) => {
  const [isRecording, setRecording] = useState(false);
  const setup = useRef<Setup | null>(null);
  // A recording keeps its camera; the change follows when it ends.
  if (setup.current === null || !isRecording) {
    setup.current = setupOf(props);
  }
  const {side, cameraId, mode, lines} = setup.current;
  const paused = props.paused ?? false;
  const {torch, zoom, exposure} = props;

  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  // Props as the last render had them, for what started before it.
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    if (track.current !== null) {
      void adjust(track.current, latest.current);
    }
  }, [torch, zoom, exposure]);

  useEffect(() => {
    const element = video.current;
    if (element === null || paused) return;
    // One for each time the camera runs: what an ended one was waiting for does nothing.
    let run: {stop(): void} | null = null;

    const start = () => {
      let active = true;
      let stream: MediaStream | null = null;
      let mine: Running | null = null;
      const stop = () => {
        active = false;
        if (mine !== null) {
          mine.onStop?.();
          if (current === mine) current = null;
        }
        stream?.getTracks().forEach((each) => each.stop());
        track.current = null;
        element.srcObject = null;
      };
      const fail = (reason: CameraFailureReason, message: string) => {
        if (!active) return;
        stop();
        latest.current.onFailed?.({reason, message});
      };

      const open = async () => {
        // A page that is not served over HTTPS has no `mediaDevices`.
        if (navigator.mediaDevices === undefined) {
          return fail('unavailable', 'The browser lets only a page served over HTTPS use the camera.');
        }
        const opened = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(cameraId === null
              ? // A computer's camera has no side, so this is a wish.
                {facingMode: {ideal: side === 'front' ? 'user' : 'environment'}}
              : {deviceId: {exact: cameraId}}),
            height: {ideal: lines},
            width: {ideal: Math.round((lines * 16) / 9)},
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
        source.addEventListener('ended', () => fail('failed', 'The camera stopped.'));
        const front = (source.getSettings().facingMode ?? (side === 'front' ? 'user' : '')) === 'user';
        element.style.transform = front ? 'scaleX(-1)' : '';
        element.srcObject = opened;
        await element.play();
        await adjust(source, latest.current);
        if (!active) return;
        mine = {
          element,
          stream: opened,
          mirrored: () => front && (latest.current.mirrored ?? false),
          photoQuality: () => latest.current.photoQuality ?? 0.9,
          records: mode === 'video',
          onStop: null,
          setRecording,
        };
        current = mine;
        const extras = extrasOf(source);
        latest.current.onStarted?.({
          hasTorch: extras.torch ?? false,
          minZoom: extras.zoom?.min ?? 1,
          maxZoom: extras.zoom?.max ?? 1,
        });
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
  }, [side, cameraId, mode, lines, paused]);

  return createElement('video', {
    ref: video,
    muted: true,
    playsInline: true,
    style: {
      width: '100%',
      height: '100%',
      objectFit: props.contentFit ?? 'cover',
      display: 'block',
      backgroundColor: 'black',
    },
  });
};
