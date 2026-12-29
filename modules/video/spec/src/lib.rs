//! Spec of the Video module: declarations only.

use std::collections::HashMap;

/// Plays video from the network or a file. Implemented in Swift with
/// AVFoundation and in Kotlin with Media3, and in TypeScript on the web.
#[crosstive::module(
    name = "VideoPlayer",
    kind = "platform",
    platforms(android, ios, tvos, web)
)]
pub trait VideoPlayer {}

/// A video. It plays while `paused` is `false`.
#[crosstive::view(name = "Video", props = VideoProps)]
pub trait Video {
    /// Moves to `position_ms` milliseconds from the start. `seeked` follows.
    fn seek_to(&self, position_ms: f64);

    /// Shows the video over the whole screen with the system's controls.
    fn enter_fullscreen(&self);

    /// Returns from the whole screen to the view.
    fn exit_fullscreen(&self);

    /// Starts Picture in Picture, where the device has it and
    /// `picture_in_picture` is `true`. Apple TV has none, so it does
    /// nothing there.
    fn enter_picture_in_picture(&self);

    /// The video can play: its length and size are known.
    #[crosstive::event]
    fn loaded(&self) -> VideoLoad;

    /// Playback moved on. Sent every `progress_interval_ms` while playing.
    #[crosstive::event]
    fn progressed(&self) -> VideoProgress;

    /// What the player is doing changed.
    #[crosstive::event]
    fn state_changed(&self) -> VideoStateChange;

    /// A `seek_to` landed.
    #[crosstive::event]
    fn seeked(&self) -> VideoPosition;

    /// The video reached its end. Not sent while `repeats` is `true`.
    #[crosstive::event]
    fn ended(&self) -> VideoPosition;

    /// The video went to the whole screen or came back.
    #[crosstive::event]
    fn fullscreen_changed(&self) -> VideoFullscreen;

    /// Picture in Picture started or stopped.
    #[crosstive::event]
    fn picture_in_picture_changed(&self) -> VideoPictureInPicture;

    /// The video could not be played.
    #[crosstive::event]
    fn failed(&self) -> VideoFailure;
}

/// What a video shows and how it plays.
#[crosstive::record]
pub struct VideoProps {
    /// The video: an `https://` or `file://` URI. A progressive file such
    /// as MP4, or an HLS stream; Android and browsers that support it also
    /// play DASH. Nothing plays while it is `None`.
    pub source: Option<String>,
    /// HTTP headers sent with each request, such as `Authorization`. For
    /// an HLS stream iOS sends only `Cookie` and `User-Agent`.
    pub headers: Option<HashMap<String, String>>,
    /// What `source` holds, for a URL whose ending does not tell. Told
    /// from the URL unless set.
    pub kind: Option<VideoKind>,
    /// A picture shown until the first frame, as an `https://` or
    /// `file://` URI.
    pub poster: Option<String>,
    /// Whether playback is stopped. `false` unless set, so a video plays
    /// as soon as it can.
    pub paused: Option<bool>,
    /// Whether the sound is off. `false` unless set.
    pub muted: Option<bool>,
    /// Loudness from `0` to `1`. `1` unless set.
    pub volume: Option<f64>,
    /// Speed, where `1` is normal. `1` unless set, and for `0` or less.
    pub rate: Option<f64>,
    /// Whether the video starts again when it ends. `false` unless set.
    pub repeats: Option<bool>,
    /// Whether the system's controls show over the video. `false` unless
    /// set.
    pub controls: Option<bool>,
    /// How the picture fits the view. `Contain` unless set.
    pub content_fit: Option<VideoFit>,
    /// Milliseconds between `progressed` events. `250` unless set; `0`
    /// sends none.
    pub progress_interval_ms: Option<u32>,
    /// Whether the user and `enter_picture_in_picture` can start Picture
    /// in Picture. `false` unless set. iOS also needs the `audio`
    /// background mode.
    pub picture_in_picture: Option<bool>,
    /// Whether the sound goes on when the app leaves the screen. `false`
    /// unless set. iOS also needs the `audio` background mode.
    pub plays_in_background: Option<bool>,
    /// What the system's controls show of the video: on the lock screen,
    /// in the notifications, on a headset, and in a car. They belong to the
    /// video that started last. Needs `plays_in_background`, and on Android
    /// the permission `FOREGROUND_SERVICE_MEDIA_PLAYBACK`.
    pub now_playing: Option<VideoDetails>,
    /// How the sound mixes with other apps'. `Solo` unless set. No effect
    /// on the web.
    pub audio_mix: Option<VideoAudioMix>,
    /// Whether the screen stays on while the video plays. `true` unless
    /// set.
    pub keeps_awake: Option<bool>,
    /// Milliseconds from the start where playback begins.
    pub start_position_ms: Option<f64>,
}

/// A video as the system's controls show it.
#[crosstive::record]
pub struct VideoDetails {
    /// The title.
    pub title: String,
    /// Who made it.
    pub artist: Option<String>,
    /// What it is part of, such as a show.
    pub album: Option<String>,
    /// The picture: a `file://` URI or an `https://` URL.
    pub artwork_uri: Option<String>,
    /// Shows buttons that go back and ahead by this many milliseconds.
    pub skip_ms: Option<f64>,
}

/// What a video source holds.
#[crosstive::enumeration]
pub enum VideoKind {
    /// One file, such as MP4.
    File,
    /// An HLS stream.
    Hls,
    /// A DASH stream.
    Dash,
}

/// How a video's picture fits its view.
#[crosstive::enumeration]
pub enum VideoFit {
    /// Shows the whole picture, with bars beside it.
    Contain,
    /// Fills the view and crops what does not fit.
    Cover,
    /// Stretches to the view's size.
    Fill,
}

/// How a video's sound mixes with other apps'.
#[crosstive::enumeration]
pub enum VideoAudioMix {
    /// Other apps' sound stops, and the silent switch of an iPhone is
    /// ignored.
    Solo,
    /// Plays along with other apps' sound.
    Mix,
    /// Other apps' sound gets quieter.
    Duck,
}

/// A video that can play.
#[crosstive::record]
pub struct VideoLoad {
    /// Length in milliseconds, or `None` for a live stream.
    pub duration_ms: Option<f64>,
    /// Width of the picture, in pixels, as shown after rotation.
    pub width: u32,
    /// Height of the picture, in pixels, as shown after rotation.
    pub height: u32,
    /// Whether it is a live stream.
    pub live: bool,
}

/// Where playback is.
#[crosstive::record]
pub struct VideoProgress {
    /// Milliseconds from the start.
    pub position_ms: f64,
    /// Milliseconds from the start that are loaded and can play without
    /// waiting.
    pub buffered_ms: f64,
    /// Length in milliseconds, or `None` for a live stream.
    pub duration_ms: Option<f64>,
}

/// What the player is doing.
#[crosstive::record]
pub struct VideoStateChange {
    /// The new state.
    pub state: VideoState,
}

/// The states of a player.
#[crosstive::enumeration]
pub enum VideoState {
    /// No source, or the source is not ready.
    Idle,
    /// Waiting for more of the video to load.
    Buffering,
    /// Playing.
    Playing,
    /// Stopped, by `paused` or by the user.
    Paused,
    /// At the end.
    Ended,
}

/// A position in a video.
#[crosstive::record]
pub struct VideoPosition {
    /// Milliseconds from the start.
    pub position_ms: f64,
}

/// Whether a video is on the whole screen.
#[crosstive::record]
pub struct VideoFullscreen {
    /// `true` once it covers the screen.
    pub fullscreen: bool,
}

/// Whether a video is in Picture in Picture.
#[crosstive::record]
pub struct VideoPictureInPicture {
    /// `true` once it plays in the small window.
    pub active: bool,
}

/// A video that did not play.
#[crosstive::record]
pub struct VideoFailure {
    /// What went wrong.
    pub message: String,
}
