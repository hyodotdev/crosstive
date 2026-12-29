//! Spec of the SpeechRecognition module: declarations only.

/// Turns speech into text. Implemented in Swift and Kotlin with the
/// system's recognizer, and in TypeScript on the web with the Web Speech API.
#[crosstive::module(
    name = "SpeechRecognition",
    kind = "platform",
    platforms(android, ios, web)
)]
pub trait SpeechRecognition {
    /// Returns whether the device can recognize speech.
    async fn is_available(&self) -> bool;

    /// Returns the languages it can recognize, as BCP 47 tags such as
    /// `"ko-KR"`. The list is empty where the system does not tell: in
    /// browsers, and before Android 13.
    async fn languages(&self) -> Vec<String>;

    /// Asks for what `listen` needs, and returns the answer: the microphone,
    /// and before iOS 26 also speech recognition.
    #[crosstive::requires(ios = "NSMicrophoneUsageDescription")]
    #[crosstive::requires(ios = "NSSpeechRecognitionUsageDescription")]
    #[crosstive::requires(android = "android.permission.RECORD_AUDIO")]
    async fn request_permission(
        &self,
    ) -> Result<SpeechRecognitionPermission, SpeechRecognitionError>;

    /// Returns the access without asking.
    async fn permission(&self) -> SpeechRecognitionPermission;

    /// Listens to the microphone, and returns the text when the user stops
    /// speaking, or when `stop` is called. The text is empty when nothing was
    /// said. `heard` reports it as it grows.
    async fn listen(
        &self,
        options: Option<ListenOptions>,
    ) -> Result<String, SpeechRecognitionError>;

    /// Ends listening. `listen` returns what was said.
    fn stop(&self);

    /// Turns the speech of a sound or video file into text.
    #[crosstive::platforms(ios)]
    async fn transcribe_ios(
        &self,
        uri: String,
        options: Option<TranscribeOptions>,
    ) -> Result<Transcript, SpeechRecognitionError>;

    /// Emits all text of the current `listen` each time it changes. Later
    /// text can correct what came before.
    #[crosstive::event]
    fn heard(&self) -> String;
}

/// How to listen.
#[crosstive::record]
pub struct ListenOptions {
    /// The language as a BCP 47 tag, such as `"ko-KR"`. The device's
    /// language unless set.
    pub language: Option<String>,
    /// Goes on over pauses, until `stop`.
    pub continuous: Option<bool>,
    /// Words that are likely, such as names, which the recognizer then
    /// prefers. Android uses them from version 13 on, browsers never.
    pub phrases: Option<Vec<String>>,
    /// Fails rather than sending the sound to a server.
    pub on_device: Option<bool>,
}

/// How to read a file.
#[crosstive::record]
pub struct TranscribeOptions {
    /// The language as a BCP 47 tag. The device's language unless set.
    pub language: Option<String>,
    /// Words that are likely, such as names.
    pub phrases: Option<Vec<String>>,
}

/// The speech of a file.
#[crosstive::record]
pub struct Transcript {
    /// All of it.
    pub text: String,
    /// The text in lines short enough for subtitles. A sentence and a pause
    /// end a line.
    pub lines: Vec<TimedText>,
    /// Each word, for example to highlight it while the sound plays.
    pub words: Vec<TimedText>,
}

/// A part of a transcript, and when it is said.
#[crosstive::record]
pub struct TimedText {
    /// What is said.
    pub text: String,
    /// Where it starts, in milliseconds from the start of the file.
    pub start_ms: f64,
    /// Where it ends, in milliseconds.
    pub end_ms: f64,
}

/// Whether the app may listen.
#[crosstive::enumeration]
pub enum SpeechRecognitionPermission {
    /// The app may listen.
    Granted,
    /// The user refused.
    Denied,
    /// The user has not answered.
    NotAsked,
}

/// Why a SpeechRecognition operation failed.
#[crosstive::error]
pub enum SpeechRecognitionError {
    /// The app may not use the microphone or speech recognition.
    PermissionDenied,
    /// It listens already, or the app is not on screen.
    Busy,
    /// The device or the browser has no recognizer: see `is_available`. Or it
    /// has no microphone, or the page is not served over HTTPS.
    Unavailable,
    /// The recognizer does not know this language, or not on the device.
    UnsupportedLanguage,
    /// The recognizer needs a network here, and there is none.
    Network,
    /// The file is not there, or holds no sound the system can read.
    Unreadable,
    /// The system reported a failure.
    Failed {
        /// What the system reported.
        message: String,
    },
}
