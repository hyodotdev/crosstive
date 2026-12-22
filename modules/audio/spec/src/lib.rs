//! Spec of the Audio module.

/// Records from the microphone and plays sound files. Implemented in Swift
/// and Kotlin, and in TypeScript on the web. Apple TV plays but does not record.
#[crosstive::module(name = "Audio", kind = "platform")]
pub trait Audio {
    /// Asks for the microphone the first time and returns the user's answer.
    /// Later calls return it without asking.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::requires(
        ios = "NSMicrophoneUsageDescription",
        android = "android.permission.RECORD_AUDIO"
    )]
    async fn request_recording_permission(&self) -> Result<MicrophoneAccess, AudioError>;

    /// Starts recording from the microphone into a new file.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::requires(
        ios = "NSMicrophoneUsageDescription",
        android = "android.permission.RECORD_AUDIO"
    )]
    async fn start_recording(&self) -> Result<(), AudioError>;

    /// Stops recording and returns the file.
    #[crosstive::platforms(android, ios, web)]
    async fn stop_recording(&self) -> Result<Recording, AudioError>;

    /// Emits about ten times a second while recording.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn recording_progress(&self) -> RecordingProgress;

    /// Emits when a recording ends before `stop_recording`, such as when a
    /// phone call or another app takes the microphone. `stop_recording` then
    /// returns what was recorded.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn recording_interrupted(&self) -> RecordingInterruption;

    /// Opens a sound for playback: a `file://` URI, such as a recording's,
    /// or an `https://` URL. Different sounds play at the same time.
    async fn load(&self, uri: String) -> Result<Sound, AudioError>;

    /// Plays the sound from its position. A sound that finished plays from
    /// the start.
    fn play(&self, sound: u32) -> Result<(), AudioError>;

    /// Pauses the sound and keeps its position.
    fn pause(&self, sound: u32) -> Result<(), AudioError>;

    /// Moves the sound to `seconds` from its start.
    fn seek(&self, sound: u32, seconds: f64) -> Result<(), AudioError>;

    /// Where the sound is and whether it plays.
    fn status(&self, sound: u32) -> Result<PlaybackStatus, AudioError>;

    /// Stops the sound and releases it. An unknown sound is ignored.
    fn unload(&self, sound: u32);

    /// Emits when a sound starts, pauses, finishes, or fails, and about four
    /// times a second while it plays.
    #[crosstive::event]
    fn playback_changed(&self) -> PlaybackStatus;

    /// Emits when a sound cannot play or stops because of an error, such as a
    /// lost connection.
    #[crosstive::event]
    fn playback_failed(&self) -> PlaybackFailure;
}

/// Whether the app may record.
#[crosstive::enumeration]
pub enum MicrophoneAccess {
    /// It may.
    Granted,
    /// It may not. The user said no, or closed the question.
    Denied,
}

/// A finished recording.
#[crosstive::record]
pub struct Recording {
    /// `file://` URI of the recording. On the web, a `blob:` URL that lasts
    /// as long as the page.
    pub uri: String,
    /// Length in seconds.
    pub duration: f64,
}

/// The state of a recording in progress.
#[crosstive::record]
pub struct RecordingProgress {
    /// Seconds recorded so far.
    pub duration: f64,
    /// Loudness of the last moment, from `0.0` (silence) to `1.0`.
    pub level: f32,
}

/// A recording that ended before it was stopped.
#[crosstive::record]
pub struct RecordingInterruption {
    /// Seconds recorded until then.
    pub duration: f64,
    /// Why it ended, for logs. The text differs between platforms.
    pub message: String,
}

/// A sound ready to play.
#[crosstive::record]
pub struct Sound {
    /// Identifies the sound in the other calls.
    pub id: u32,
    /// Length in seconds.
    pub duration: f64,
}

/// Where a sound is and whether it plays.
#[crosstive::record]
pub struct PlaybackStatus {
    /// The sound's `id`.
    pub sound: u32,
    /// Seconds from the start.
    pub position: f64,
    /// Length in seconds.
    pub duration: f64,
    /// Whether it is playing now.
    pub playing: bool,
    /// Whether it played to the end.
    pub finished: bool,
}

/// A sound that failed.
#[crosstive::record]
pub struct PlaybackFailure {
    /// The sound's `id`.
    pub sound: u32,
    /// Why it failed, for logs. The text differs between platforms.
    pub message: String,
}

/// Why an Audio operation failed.
#[crosstive::error]
pub enum AudioError {
    /// The user did not allow the microphone.
    PermissionDenied,
    /// A recording is already in progress.
    Busy,
    /// No recording is in progress.
    NotRecording,
    /// No loaded sound has this id.
    NotLoaded,
    /// The sound could not be opened.
    CannotLoad {
        /// What the operating system reported.
        message: String,
    },
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
