//! Spec of the OnDeviceAi module: declarations only.

/// Writes and reads text with the language model that is part of the
/// system, so nothing leaves the device. Implemented in Swift with Apple's
/// Foundation Models, in Kotlin with Gemini Nano through ML Kit, and on the
/// web with the browser's built-in model. Many devices have no model: ask
/// `availability` first and offer the feature only where there is one.
#[crosstive::module(name = "OnDeviceAi", kind = "platform", platforms(android, ios, web))]
pub trait OnDeviceAi {
    /// Whether the device has a model and it can be used now.
    async fn availability(&self) -> AiAvailability;

    /// Gets the model ready, so the next call answers sooner. Downloads it
    /// when `availability` is `Downloadable`, which can take minutes, and
    /// emits `download_progress`. Call it when the user opens the screen
    /// that needs it. A browser downloads only after the user pressed
    /// something. iOS downloads its model by itself, so there it fails with
    /// `NotReady` until that is done.
    async fn prepare(&self) -> Result<(), OnDeviceAiError>;

    /// How far the download of `prepare` is.
    #[crosstive::event]
    fn download_progress(&self) -> AiDownloadProgress;

    /// Answers `prompt` with text. One answer is written at a time.
    async fn generate(
        &self,
        prompt: String,
        options: GenerateOptions,
    ) -> Result<String, OnDeviceAiError>;

    /// The text of the running `generate` so far, each time it grows. The
    /// last one is the whole answer and comes before `generate` returns.
    #[crosstive::event]
    fn text(&self) -> AiText;

    /// Answers `prompt` with a value that fits `schema`, for sorting text into
    /// categories or taking facts out of it. `schema` is a JSON Schema made
    /// of `type` (`object`, `array`, `string`, `number`, `integer`,
    /// `boolean`), `properties`, `required`, `items`, `minItems`, `maxItems`,
    /// `enum` of strings, and `description`. Any other key fails with
    /// `InvalidInput`.
    async fn generate_json(
        &self,
        prompt: String,
        schema: crosstive::Json,
        options: GenerateOptions,
    ) -> Result<crosstive::Json, OnDeviceAiError>;

    /// The main points of `text`, in its own language.
    async fn summarize(
        &self,
        text: String,
        options: SummarizeOptions,
    ) -> Result<Vec<String>, OnDeviceAiError>;

    /// `text` written again in another style, in its own language.
    async fn rewrite(&self, text: String, style: RewriteStyle) -> Result<String, OnDeviceAiError>;

    /// `text` with its spelling, grammar, and punctuation corrected, and
    /// nothing else changed.
    async fn proofread(&self, text: String) -> Result<String, OnDeviceAiError>;

    /// Stops the answer being written; its call fails with `Cancelled`. Does
    /// nothing when none is.
    fn cancel(&self);

    /// How many tokens `text` takes, or nothing where the system does not
    /// tell. A token is about three or four letters of English, and about one
    /// of Korean.
    async fn count_tokens(&self, text: String) -> Result<Option<u32>, OnDeviceAiError>;

    /// Whether the model also reads pictures.
    async fn supports_images(&self) -> bool;

    /// How many tokens one call can hold: instructions, history, prompt, and
    /// answer together.
    async fn token_limit(&self) -> Result<u32, OnDeviceAiError>;
}

/// Whether the model can be used.
#[crosstive::enumeration]
pub enum AiAvailability {
    /// It answers now.
    Available,
    /// The device can have it. `prepare` downloads it.
    Downloadable,
    /// It is being downloaded, by `prepare` or by the system.
    Downloading,
    /// The user has Apple Intelligence turned off in Settings.
    TurnedOff,
    /// This device, system version, or browser has none.
    Unsupported,
}

/// How far a download is.
#[crosstive::record]
pub struct AiDownloadProgress {
    /// Bytes downloaded, or nothing where the system does not tell.
    pub bytes: Option<f64>,
    /// From `0` to `1`, or nothing where the system does not tell.
    pub fraction: Option<f64>,
}

/// The answer so far.
#[crosstive::record]
pub struct AiText {
    /// All of it, from its start.
    pub text: String,
}

/// How to answer.
#[crosstive::record]
pub struct GenerateOptions {
    /// Who the model is and how it should answer. The model follows it over
    /// the prompt, so never put the user's text here.
    pub instructions: Option<String>,
    /// What was said before, oldest first. The module keeps nothing between
    /// calls: for a chat, pass the messages each time.
    pub history: Option<Vec<AiMessage>>,
    /// Pictures the prompt is about, as `file://` URIs. On the web, any address
    /// the page can load. `supports_images` tells where they work.
    pub images: Option<Vec<String>>,
    /// How much the answers to one prompt differ, from `0` to `1`. The
    /// model's own unless set. Browsers ignore it.
    pub temperature: Option<f64>,
    /// The answer stops after this many tokens. Browsers ignore it.
    pub max_tokens: Option<u32>,
}

/// One message of a conversation.
#[crosstive::record]
pub struct AiMessage {
    /// Who wrote it.
    pub role: AiRole,
    /// What it says.
    pub text: String,
}

/// Who wrote a message.
#[crosstive::enumeration]
pub enum AiRole {
    /// The user of the app.
    User,
    /// The model.
    Assistant,
}

/// What a summary looks like.
#[crosstive::record]
pub struct SummarizeOptions {
    /// The most points to return, from `1` to `10`. `3` unless set.
    pub max_points: Option<u32>,
}

/// How to write a text again.
#[crosstive::enumeration]
pub enum RewriteStyle {
    /// Fewer words.
    Shorter,
    /// More detail.
    Longer,
    /// Warm and casual.
    Friendly,
    /// Polite and businesslike.
    Professional,
    /// The same meaning in other words.
    Rephrased,
    /// With fitting emoji added.
    WithEmoji,
}

/// Why an OnDeviceAi operation failed.
#[crosstive::error]
pub enum OnDeviceAiError {
    /// The device has no model, or it is turned off.
    Unavailable,
    /// The model is not downloaded. Call `prepare`.
    NotReady,
    /// Another answer is being written.
    Busy,
    /// `cancel` stopped the answer.
    Cancelled,
    /// The app is not in front, where Android lets it use the model.
    InBackground,
    /// The input, or the input with its answer, is longer than the model can
    /// hold. Send less of it.
    TooLong,
    /// The model does not answer this, for safety.
    Refused {
        /// What the system said.
        message: String,
    },
    /// The model does not know the language.
    UnsupportedLanguage,
    /// Too many calls in a short time. Try again later.
    RateLimited,
    /// A value of the call is wrong.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The model's answer did not fit the schema. Asking again may work.
    BadAnswer,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
