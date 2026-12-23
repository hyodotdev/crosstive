import type {
  AudioMode,
  ControlOptions,
  PlaybackFailure,
  PlaybackOptions,
  PlaybackStatus,
  Repeat,
  Sound,
  Track,
} from '../src';
import {recordedDurations} from './recording';
import {error, listeners} from './shared';

const playback = listeners<PlaybackStatus>();
const failures = listeners<PlaybackFailure>();

export const onPlaybackChanged = playback.add;
export const onPlaybackFailed = failures.add;

const sounds = new Map<number, LoadedSound>();
let nextSound = 1;

/** A loaded sound: its tracks, and the element that has the one that plays. */
class LoadedSound {
  readonly audio = new Audio();
  private index = 0;
  private repeats: Repeat = 'off';
  private rate = 1;
  private isWaiting = false;
  /** The app started the sound and did not pause it. */
  private isPlaying = false;

  constructor(
    readonly id: number,
    private readonly tracks: Track[],
  ) {
    this.audio.preload = 'auto';
  }

  get track(): Track {
    return this.tracks[this.index];
  }

  get speed(): number {
    return this.rate;
  }

  /** Loads the first track. */
  async open(): Promise<number> {
    const {audio} = this;
    await new Promise<void>((resolve, reject) => {
      audio.onloadedmetadata = () => resolve();
      audio.onerror = () =>
        reject(error('cannot-load', {message: audio.error?.message || `${this.track.uri} cannot be played.`}));
      audio.src = this.track.uri;
    });
    audio.onloadedmetadata = () => this.report();
    audio.onerror = () => this.fail(this.reason);
    audio.onplay = () => this.report();
    audio.onpause = () => {
      // The end reports itself, and a headset or the browser pauses without the app.
      if (!audio.ended) {
        this.isPlaying = false;
        this.report();
      }
    };
    audio.ontimeupdate = () => {
      if (!audio.paused && !audio.ended) {
        this.report();
      }
    };
    audio.onwaiting = () => this.wait(true);
    audio.onplaying = () => this.wait(false);
    audio.onended = () => this.end();
    return this.duration;
  }

  private get duration(): number {
    const {duration} = this.audio;
    // A live stream has no length.
    return Number.isFinite(duration) ? duration : (recordedDurations.get(this.track.uri) ?? 0);
  }

  private get reason(): string {
    return this.audio.error?.message || 'The browser cannot play the sound.';
  }

  /** A track that failed has to be loaded again. */
  requirePlayable(): void {
    if (this.audio.error !== null) {
      throw error('failed', {message: this.reason});
    }
  }

  private fail(message: string): void {
    this.isPlaying = false;
    this.report();
    failures.emit({sound: this.id, message});
  }

  private wait(isWaiting: boolean): void {
    this.isWaiting = isWaiting;
    this.report();
  }

  private report(): void {
    playback.emit(this.status());
    controls.update(this);
  }

  status(): PlaybackStatus {
    const {audio} = this;
    const finished = audio.ended && this.next() === null;
    const playing = this.isPlaying && !finished && audio.error === null;
    return {
      sound: this.id,
      track: this.index,
      position: finished ? this.duration : audio.currentTime,
      duration: this.duration,
      playing,
      waiting: playing && this.isWaiting,
      finished,
    };
  }

  // The tracks.

  /** What follows the track. An element that loops does so itself. */
  private next(): number | null {
    if (this.index + 1 < this.tracks.length) {
      return this.index + 1;
    }
    return this.repeats === 'all' ? 0 : null;
  }

  private end(): void {
    const next = this.next();
    if (next === null) {
      this.isPlaying = false;
      this.report();
    } else {
      this.skipTo(next);
    }
  }

  skipTo(track: number): void {
    this.requireTrack(track);
    this.index = track;
    this.audio.src = this.track.uri;
    // A new source starts at the normal speed.
    this.audio.playbackRate = this.rate;
    if (this.isPlaying) {
      this.start();
    }
    this.report();
  }

  skipToNext(): void {
    const next = this.next();
    if (next !== null) {
      this.skipTo(next);
    }
  }

  /** Goes to the start of the track first, as every player does. */
  skipToPrevious(): void {
    if (this.audio.currentTime > 3 || (this.index === 0 && this.repeats !== 'all')) {
      this.seek(0);
    } else {
      this.skipTo(this.index > 0 ? this.index - 1 : this.tracks.length - 1);
    }
  }

  private requireTrack(track: number): void {
    if (this.tracks[track] === undefined) {
      throw error('no-such-track');
    }
  }

  add(tracks: readonly Track[], position = this.tracks.length): void {
    if (position > this.tracks.length) {
      throw error('no-such-track');
    }
    this.tracks.splice(position, 0, ...tracks);
    if (position <= this.index) {
      this.index += tracks.length;
    }
    this.report();
  }

  remove(track: number): void {
    this.requireTrack(track);
    if (this.tracks.length === 1) {
      return;
    }
    this.tracks.splice(track, 1);
    if (track === this.index) {
      this.skipTo(Math.min(track, this.tracks.length - 1));
    } else {
      this.index -= track < this.index ? 1 : 0;
      this.report();
    }
  }

  // Playback.

  play(): void {
    this.isPlaying = true;
    if (this.audio.ended) {
      if (this.index > 0) {
        this.skipTo(0);
        return;
      }
      this.audio.currentTime = 0;
    }
    this.start();
  }

  private start(): void {
    this.audio.play().catch((thrown: unknown) => {
      // The browser wants a tap first. A broken sound reports through `onerror`.
      if (thrown instanceof DOMException && thrown.name === 'NotAllowedError') {
        this.fail(thrown.message);
      }
    });
  }

  pause(): void {
    this.isPlaying = false;
    this.audio.pause();
  }

  seek(seconds: number): void {
    this.audio.currentTime = Number.isFinite(seconds) ? Math.max(seconds, 0) : 0;
    controls.update(this);
  }

  adjust({volume, rate, repeats}: PlaybackOptions): void {
    if (volume != null && Number.isFinite(volume)) {
      this.audio.volume = Math.min(Math.max(volume, 0), 1);
    }
    if (rate != null && Number.isFinite(rate)) {
      this.rate = Math.min(Math.max(rate, 0.25), 4);
      this.audio.playbackRate = this.rate;
    }
    if (repeats != null) {
      this.repeats = repeats;
      this.audio.loop = repeats === 'track';
    }
    controls.update(this);
  }

  close(): void {
    const {audio} = this;
    audio.onerror = audio.onpause = audio.onplay = audio.onended = null;
    audio.onwaiting = audio.onplaying = audio.ontimeupdate = audio.onloadedmetadata = null;
    audio.pause();
    audio.removeAttribute('src');
  }
}

/** The controls that the browser and its device show, for one sound at a time. */
const controls = {
  sound: null as LoadedSound | null,
  /** The track that the browser shows. */
  track: null as Track | null,

  show(sound: LoadedSound, skipSeconds: number | null): void {
    this.hide();
    this.sound = sound;
    const jump = (seconds: number) => () => sound.seek(sound.audio.currentTime + seconds);
    this.handle({
      play: () => sound.play(),
      pause: () => sound.pause(),
      seekto: ({seekTime}) => sound.seek(seekTime ?? 0),
      ...(skipSeconds !== null
        ? {seekbackward: jump(-skipSeconds), seekforward: jump(skipSeconds)}
        : {nexttrack: () => sound.skipToNext(), previoustrack: () => sound.skipToPrevious()}),
    });
    this.update(sound);
  },

  hide(): void {
    if (this.sound !== null) {
      this.sound = null;
      this.track = null;
      this.handle({});
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  },

  handle(handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler>>): void {
    const all: MediaSessionAction[] = [
      'play',
      'pause',
      'seekto',
      'seekbackward',
      'seekforward',
      'nexttrack',
      'previoustrack',
    ];
    for (const action of all) {
      try {
        navigator.mediaSession.setActionHandler(action, handlers[action] ?? null);
      } catch {
        // A browser without this button.
      }
    }
  },

  update(sound: LoadedSound): void {
    if (sound !== this.sound) {
      return;
    }
    const {track} = sound;
    if (track !== this.track) {
      this.track = track;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title ?? document.title,
        artist: track.artist ?? '',
        album: track.album ?? '',
        artwork: track.artwork ? [{src: track.artwork}] : [],
      });
    }
    const {duration, position, playing} = sound.status();
    navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    navigator.mediaSession.setPositionState?.(
      duration > 0
        ? {duration, position: Math.min(position, duration), playbackRate: sound.speed}
        : undefined,
    );
  },
};

function find(sound: number): LoadedSound {
  const loaded = sounds.get(sound);
  if (loaded === undefined) {
    throw error('not-loaded');
  }
  return loaded;
}

function findPlayable(sound: number): LoadedSound {
  const loaded = find(sound);
  loaded.requirePlayable();
  return loaded;
}

export const load = (uri: string): Promise<Sound> => loadTracks([{uri}]);

export async function loadTracks(tracks: readonly Track[]): Promise<Sound> {
  if (tracks.length === 0) {
    throw error('no-such-track');
  }
  const sound = new LoadedSound(nextSound++, [...tracks]);
  const duration = await sound.open();
  sounds.set(sound.id, sound);
  return {id: sound.id, duration};
}

export function addTracks(sound: number, tracks: readonly Track[], position?: number | null): void {
  find(sound).add(tracks, position ?? undefined);
}

export function removeTrack(sound: number, track: number): void {
  find(sound).remove(track);
}

export function skipTo(sound: number, track: number): void {
  find(sound).skipTo(track);
}

export function play(sound: number): void {
  findPlayable(sound).play();
}

export function pause(sound: number): void {
  find(sound).pause();
}

export function seek(sound: number, seconds: number): void {
  findPlayable(sound).seek(seconds);
}

export function adjust(sound: number, options: PlaybackOptions): void {
  find(sound).adjust(options);
}

export function status(sound: number): PlaybackStatus {
  return find(sound).status();
}

export function unload(sound: number): void {
  const loaded = sounds.get(sound);
  if (loaded !== undefined) {
    sounds.delete(sound);
    if (controls.sound === loaded) {
      controls.hide();
    }
    loaded.close();
  }
}

/** Only Safari lets a page choose. Other browsers play along with other apps. */
export function setMode({mix, obeysSilentSwitch}: AudioMode): void {
  const {audioSession} = navigator as {audioSession?: {type: string}};
  if (audioSession !== undefined) {
    audioSession.type =
      mix === 'mix' || obeysSilentSwitch ? 'ambient' : mix === 'duck' ? 'transient' : 'playback';
  }
}

export function showControls(sound: number, options?: ControlOptions | null): void {
  const loaded = find(sound);
  if ('mediaSession' in navigator) {
    controls.show(loaded, options?.skipSeconds || null);
  }
}

export function hideControls(): void {
  controls.hide();
}
