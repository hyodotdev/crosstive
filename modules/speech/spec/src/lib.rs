//! Spec of the Speech module: declarations only.

/// Reads text aloud with the system's voices. Implemented in Swift and
/// Kotlin, and in TypeScript on the web with the Web Speech API.
#[crosstive::module(name = "Speech", kind = "platform", platforms(android, ios, tvos, web))]
pub trait Speech {
    /// Reads `text` aloud after what is already waiting, and returns its
    /// id at once. Events carry the id.
    async fn speak(&self, text: String, options: SpeechOptions) -> Result<String, SpeechError>;

    /// Stops reading and drops everything waiting. `stopped` follows for
    /// each one.
    async fn stop(&self);

    /// Holds reading where it is. Returns `false` when nothing is being read.
    /// Android stops instead, since it cannot pause, and returns `false`.
    async fn pause(&self) -> bool;

    /// Goes on after `pause`. Returns `false` when nothing was paused.
    async fn resume(&self) -> bool;

    /// Whether something is being read or waits to be.
    async fn is_speaking(&self) -> bool;

    /// The voices on the device.
    async fn voices(&self) -> Vec<Voice>;

    /// Reading of one text began.
    #[crosstive::event]
    fn started(&self) -> Utterance;

    /// The voice reached a word. Not every voice reports it.
    #[crosstive::event]
    fn word_reached(&self) -> SpokenWord;

    /// One text was read to its end.
    #[crosstive::event]
    fn finished(&self) -> Utterance;

    /// One text was stopped before its end.
    #[crosstive::event]
    fn stopped(&self) -> Utterance;

    /// One text could not be read.
    #[crosstive::event]
    fn failed(&self) -> SpeechFailure;
}

/// How a text is read.
#[crosstive::record]
pub struct SpeechOptions {
    /// A BCP 47 language tag, such as `ko-KR`. The device's language
    /// unless set.
    pub language: Option<String>,
    /// The `id` of a voice from `voices`, which wins over `language`. The
    /// system's choice for the language unless set.
    pub voice: Option<String>,
    /// Speed, where `1` is the voice's normal speed, from `0.1` to `4`. iOS
    /// only comes close to a speed in between.
    pub rate: Option<f64>,
    /// Pitch, where `1` is the voice's own, from `0.5` to `2`.
    pub pitch: Option<f64>,
    /// Loudness from `0` to `1`. `1` unless set.
    pub volume: Option<f64>,
    /// Whether everything waiting is dropped first, so this text is read
    /// at once. `false` unless set.
    pub interrupt: Option<bool>,
}

/// A voice of the device.
#[crosstive::record]
pub struct Voice {
    /// What `SpeechOptions.voice` takes.
    pub id: String,
    /// The name the system shows.
    pub name: String,
    /// Its BCP 47 language tag.
    pub language: String,
    /// How good it sounds. Always `Default` on the web.
    pub quality: VoiceQuality,
    /// Whether it needs the network.
    pub needs_network: bool,
}

/// How good a voice sounds.
#[crosstive::enumeration]
pub enum VoiceQuality {
    /// The small voice every device has.
    Default,
    /// A larger voice the user downloaded.
    Enhanced,
    /// The best voice the system offers.
    Premium,
}

/// One text given to `speak`.
#[crosstive::record]
pub struct Utterance {
    /// The id `speak` returned.
    pub id: String,
}

/// A word the voice reached.
#[crosstive::record]
pub struct SpokenWord {
    /// The id `speak` returned.
    pub id: String,
    /// Where the word starts in the text, in UTF-16 units as JavaScript
    /// counts them.
    pub start: u32,
    /// How many UTF-16 units long it is.
    pub length: u32,
}

/// A text that could not be read.
#[crosstive::record]
pub struct SpeechFailure {
    /// The id `speak` returned.
    pub id: String,
    /// What went wrong.
    pub message: String,
}

/// Why a Speech operation failed.
#[crosstive::error]
pub enum SpeechError {
    /// The device has no speech engine, or the browser none.
    Unavailable,
    /// The text is empty or too long for the engine, or an option is out
    /// of range.
    InvalidInput {
        /// What is wrong.
        message: String,
    },
    /// The device has no voice with this `voice`.
    NotFound,
    /// The device has no voice for this `language`.
    UnsupportedLanguage,
}
