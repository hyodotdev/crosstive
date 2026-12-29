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
    async fn request_permission(&self) -> Result<MicrophonePermission, AudioError>;

    /// Returns the access to the microphone without asking.
    #[crosstive::platforms(android, ios, web)]
    async fn permission(&self) -> Result<MicrophonePermission, AudioError>;

    /// The microphones the device has now, such as one in a headset.
    #[crosstive::platforms(android, ios, web)]
    async fn microphones(&self) -> Result<Vec<Microphone>, AudioError>;

    /// Starts recording from the microphone into a new file.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::requires(
        ios = "NSMicrophoneUsageDescription",
        android = "android.permission.RECORD_AUDIO"
    )]
    async fn start_recording(&self, options: Option<RecordingOptions>) -> Result<(), AudioError>;

    /// Pauses the recording. What is said until `resume_recording` is left
    /// out. Does nothing once an interruption ended the recording.
    #[crosstive::platforms(android, ios, web)]
    async fn pause_recording(&self) -> Result<(), AudioError>;

    /// Goes on with a paused recording, in the same file. Does nothing once an
    /// interruption ended the recording.
    #[crosstive::platforms(android, ios, web)]
    async fn resume_recording(&self) -> Result<(), AudioError>;

    /// Stops recording and returns the file.
    #[crosstive::platforms(android, ios, web)]
    async fn stop_recording(&self) -> Result<Recording, AudioError>;

    /// Emits about ten times a second while recording.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn recording_progressed(&self) -> RecordingProgress;

    /// Emits when a recording ends before `stop_recording`, such as when a
    /// phone call or another app takes the microphone, or at `max_duration_ms`.
    /// `stop_recording` then returns what was recorded.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn recording_interrupted(&self) -> RecordingInterruption;

    /// Starts to give what the microphone hears to `heard`, without a file.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::requires(
        ios = "NSMicrophoneUsageDescription",
        android = "android.permission.RECORD_AUDIO"
    )]
    async fn start_listening(&self, options: Option<ListeningOptions>) -> Result<(), AudioError>;

    /// Stops what `start_listening` started. Without it, nothing happens.
    #[crosstive::platforms(android, ios, web)]
    async fn stop_listening(&self) -> Result<(), AudioError>;

    /// Emits about ten times a second between `start_listening` and
    /// `stop_listening`.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn heard(&self) -> HeardSound;

    /// Emits when listening ends before `stop_listening`, such as when a phone
    /// call takes the microphone.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn listening_interrupted(&self) -> ListeningInterruption;

    /// Opens a sound for playback: a `file://` URI, such as a recording's,
    /// or an `https://` URL. Different sounds play at the same time.
    async fn load(&self, uri: String) -> Result<Sound, AudioError>;

    /// Opens several tracks as one sound that plays them one after another,
    /// also while the app is in the background. Resolves once the first is
    /// ready.
    async fn load_tracks(&self, tracks: Vec<Track>) -> Result<Sound, AudioError>;

    /// Adds tracks to a sound: before the track at `position`, or at the end
    /// without it.
    fn add_tracks(
        &self,
        sound: u32,
        tracks: Vec<Track>,
        position: Option<u32>,
    ) -> Result<(), AudioError>;

    /// Takes a track out of a sound. When it is the one that plays, the next
    /// one follows. The last track stays.
    fn remove_track(&self, sound: u32, track: u32) -> Result<(), AudioError>;

    /// Goes to the start of the track at this position, from `0`. The sound
    /// goes on when it plays, and stays paused when not.
    fn skip_to(&self, sound: u32, track: u32) -> Result<(), AudioError>;

    /// Plays the sound from its position. A sound that finished plays from
    /// the start.
    fn play(&self, sound: u32) -> Result<(), AudioError>;

    /// Pauses the sound and keeps its position.
    fn pause(&self, sound: u32) -> Result<(), AudioError>;

    /// Moves the sound to `position_ms` milliseconds from the start of its
    /// track.
    fn seek_to(&self, sound: u32, position_ms: f64) -> Result<(), AudioError>;

    /// Changes how the sound plays, also while it does. What is not set stays
    /// as it is.
    fn adjust(&self, sound: u32, options: PlaybackOptions) -> Result<(), AudioError>;

    /// Where the sound is and whether it plays.
    fn status(&self, sound: u32) -> Result<PlaybackStatus, AudioError>;

    /// Stops the sound and releases it. An unknown sound is ignored.
    fn unload(&self, sound: u32);

    /// Decides how the app's sounds go with the sounds of other apps, for all
    /// sounds from now on. What is not set is as if it was never called.
    fn set_mode(&self, mode: AudioMode);

    /// Shows the sound on the lock screen, in the notification center or
    /// shade, and on a headset or car, and lets the user control it there. On
    /// the web, where the browser and its device do so. One sound has them at
    /// a time.
    fn show_controls(&self, sound: u32, options: Option<ControlOptions>) -> Result<(), AudioError>;

    /// Takes the controls away. `unload` of their sound does so too.
    fn hide_controls(&self);

    /// Emits when a sound starts, pauses, waits, finishes, fails, or goes to
    /// another place or track, and about four times a second while it plays.
    #[crosstive::event]
    fn playback_changed(&self) -> PlaybackStatus;

    /// Emits when a sound cannot play or stops because of an error, such as a
    /// lost connection.
    #[crosstive::event]
    fn playback_failed(&self) -> PlaybackFailure;
}

/// Whether the app may record.
#[crosstive::enumeration]
pub enum MicrophonePermission {
    /// It may.
    Granted,
    /// It may not. The user said no, or closed the question.
    Denied,
    /// The user was not asked yet. `request_permission` never
    /// returns it.
    NotAsked,
}

/// A microphone.
#[crosstive::record]
pub struct Microphone {
    /// Chooses it in the options of a recording.
    pub id: String,
    /// Its name, to show. Empty in a browser before the user allowed the
    /// microphone.
    pub name: String,
}

/// How to record.
#[crosstive::record]
pub struct RecordingOptions {
    /// How the sound is kept. `Standard` unless set. A browser records in its
    /// own way.
    pub quality: Option<RecordingQuality>,
    /// Ends the recording after this many milliseconds, which
    /// `recording_interrupted` tells.
    pub max_duration_ms: Option<f64>,
    /// The `id` of a microphone. The system chooses unless set, and when it is
    /// gone.
    pub microphone: Option<String>,
    /// Records on when the app leaves the screen, with this notification on
    /// Android. Unset, Android ends the recording there, and before Android 10
    /// records silence. iOS needs the `audio` background mode and shows its
    /// own sign.
    pub background_notification_android: Option<RecordingNotification>,
}

/// How much of the sound a recording keeps.
#[crosstive::enumeration]
pub enum RecordingQuality {
    /// For speech in small files: 16,000 samples a second, about 0.25 MB a
    /// minute.
    Voice,
    /// 44,100 samples a second in mono, about 0.7 MB a minute.
    Standard,
    /// For music: 48,000 samples a second in stereo, where the microphone has
    /// it, about 1.9 MB a minute.
    High,
}

/// The notification that Android shows while the app records in the background.
#[crosstive::record]
pub struct RecordingNotification {
    /// Its title.
    pub title: String,
    /// Its text.
    pub text: Option<String>,
}

/// How to listen.
#[crosstive::record]
pub struct ListeningOptions {
    /// Samples a second of `heard`, from `8000` to `48000`; another number
    /// fails with `InvalidInput`. `16000` unless set, which is what speech models
    /// expect.
    pub sample_rate: Option<u32>,
    /// The `id` of a microphone. The system chooses unless set, and when it is
    /// gone.
    pub microphone: Option<String>,
}

/// A moment of what the microphone hears.
#[crosstive::record]
pub struct HeardSound {
    /// The samples in mono, each a signed 16-bit number, low byte first (PCM).
    pub samples: Vec<u8>,
    /// Samples a second.
    pub sample_rate: u32,
    /// Loudness of the moment, from `0.0` (silence) to `1.0`.
    pub level: f32,
}

/// Listening that ended before it was stopped.
#[crosstive::record]
pub struct ListeningInterruption {
    /// Why it ended, for logs. The text differs between platforms.
    pub message: String,
}

/// A finished recording.
#[crosstive::record]
pub struct Recording {
    /// `file://` URI of the recording. On the web, a `blob:` URL that lasts
    /// as long as the page.
    pub uri: String,
    /// Length in milliseconds.
    pub duration_ms: f64,
}

/// The state of a recording in progress.
#[crosstive::record]
pub struct RecordingProgress {
    /// Milliseconds recorded so far.
    pub duration_ms: f64,
    /// Loudness of the last moment, from `0.0` (silence) to `1.0`.
    pub level: f32,
}

/// A recording that ended before it was stopped.
#[crosstive::record]
pub struct RecordingInterruption {
    /// Milliseconds recorded until then.
    pub duration_ms: f64,
    /// Why it ended, for logs. The text differs between platforms.
    pub message: String,
}

/// One of the sounds that play one after another, and what the controls show
/// of it.
#[crosstive::record]
pub struct Track {
    /// A `file://` URI or an `https://` URL.
    pub uri: String,
    /// The title in the controls. The app's name unless set.
    pub title: Option<String>,
    /// Who made it.
    pub artist: Option<String>,
    /// What it is part of, such as an album or a podcast.
    pub album: Option<String>,
    /// The picture in the controls: a `file://` URI or an `https://` URL.
    pub artwork_uri: Option<String>,
}

/// A sound ready to play.
#[crosstive::record]
pub struct Sound {
    /// Identifies the sound in the other calls.
    pub id: u32,
    /// Length of the first track in milliseconds. `None` for a live stream.
    pub duration_ms: Option<f64>,
}

/// How a sound plays.
#[crosstive::record]
pub struct PlaybackOptions {
    /// From `0`, silent, to `1`, as loud as the device is set. A browser on an
    /// iPhone or iPad ignores it.
    pub volume: Option<f64>,
    /// How fast it plays, with the same pitch: `1` is as recorded. From `0.25`
    /// to `4`.
    pub rate: Option<f64>,
    /// What plays after the end.
    pub repeats: Option<Repeat>,
}

/// What plays after the end of a track.
#[crosstive::enumeration]
pub enum Repeat {
    /// The next track, and nothing after the last.
    Off,
    /// The same track again.
    Track,
    /// The next track, and the first after the last.
    All,
}

/// How the app's sounds go with the device's.
#[crosstive::record]
pub struct AudioMode {
    /// What happens to the sound of other apps. `Solo` unless set.
    pub mix: Option<AudioMix>,
    /// Whether the silent switch of an iPhone silences the app. Recording and
    /// playback in the background are not possible with it. `false` unless
    /// set.
    pub obeys_silent_switch: Option<bool>,
    /// Plays through the earpiece at the ear, as in a call, on a phone that
    /// has one. `false` unless set.
    pub uses_earpiece: Option<bool>,
}

/// How the app's sound mixes with other apps'.
#[crosstive::enumeration]
pub enum AudioMix {
    /// Other apps' sound stops, and theirs pauses the app's.
    Solo,
    /// Plays along with other apps' sound.
    Mix,
    /// Other apps' sound gets quieter while the app's plays.
    Duck,
}

/// Which buttons the controls have, besides play, pause, and the position.
#[crosstive::record]
pub struct ControlOptions {
    /// Shows buttons that go this many milliseconds back and ahead, for
    /// speech, in place of the ones for the tracks.
    pub skip_ms: Option<f64>,
}

/// Where a sound is and whether it plays.
#[crosstive::record]
pub struct PlaybackStatus {
    /// The sound's `id`.
    pub sound: u32,
    /// The position of the track among the sound's, from `0`.
    pub track: u32,
    /// Milliseconds from the start of the track.
    pub position_ms: f64,
    /// Length of the track in milliseconds. `None` for a live stream, and
    /// until the track is loaded.
    pub duration_ms: Option<f64>,
    /// Whether it is playing now, or waiting for the network to go on.
    pub playing: bool,
    /// Whether it is waiting for the network.
    pub waiting: bool,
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
    /// A recording is already in progress, or the app already listens.
    Busy,
    /// No recording is in progress.
    NotRecording,
    /// No loaded sound has this id, or it has no track at this position.
    NotFound,
    /// The sound could not be opened.
    Unreadable {
        /// What the operating system reported.
        message: String,
    },
    /// The server of an `https://` sound could not be reached.
    Network {
        /// What the operating system reported.
        message: String,
    },
    /// `load_tracks` got no track, or a sample rate is out of range.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
