//! Spec of the Translator module: declarations only.

/// Translates text and tells its language, on the device. Implemented in Swift
/// with the Translation and Natural Language frameworks, in Kotlin with ML
/// Kit, and in TypeScript with the browser's own translator.
///
/// Languages are BCP 47 tags such as `ko` or `pt-BR`.
#[crosstive::module(name = "Translator", kind = "platform", platforms(android, ios, web))]
pub trait Translator {
    /// Translates `text`. Downloads what is missing as `prepare` does. A text
    /// that is in the language already comes back as it is.
    async fn translate(
        &self,
        text: String,
        options: Option<TranslateOptions>,
    ) -> Result<String, TranslatorError>;

    /// Translates many texts of one language, in one go, and returns them in
    /// the same order.
    async fn translate_all(
        &self,
        texts: Vec<String>,
        options: Option<TranslateOptions>,
    ) -> Result<Vec<String>, TranslatorError>;

    /// The languages `text` may be in, the likeliest first. Empty when it has
    /// too little to tell.
    async fn identify(&self, text: String) -> Result<Vec<LanguageGuess>, TranslatorError>;

    /// The languages this device can translate. Empty before iOS 18, and in a
    /// browser, which does not list them: ask `availability` there.
    async fn languages(&self) -> Result<Vec<String>, TranslatorError>;

    /// Whether the device can translate from `from` to `to`.
    async fn availability(
        &self,
        from: String,
        to: String,
    ) -> Result<TranslatorAvailability, TranslatorError>;

    /// Downloads what a translation from `from` to `to` needs, so that it later
    /// works without a connection. iOS asks the user first. A browser downloads
    /// only after the user pressed something.
    async fn prepare(&self, from: String, to: String) -> Result<(), TranslatorError>;

    /// Deletes the download of a language. iOS leaves this to the user, in
    /// Settings.
    #[crosstive::platforms(android)]
    async fn remove_android(&self, language: String) -> Result<(), TranslatorError>;
}

/// What to translate between.
#[crosstive::record]
pub struct TranslateOptions {
    /// The language of the text. Found from the text unless set.
    pub from: Option<String>,
    /// The language to translate to. That of the device unless set.
    pub to: Option<String>,
}

/// A language a text may be in.
#[crosstive::record]
pub struct LanguageGuess {
    /// Its tag.
    pub language: String,
    /// How likely it is, from `0` to `1`.
    pub confidence: f64,
}

/// Whether two languages can be translated.
#[crosstive::enumeration]
pub enum TranslatorAvailability {
    /// It works now, also without a connection.
    Available,
    /// `prepare` or the first translation downloads what is missing.
    Downloadable,
    /// It is being downloaded.
    Downloading,
    /// This device cannot translate the two, or cannot translate at all.
    Unavailable,
}

/// Why a translation failed.
#[crosstive::error]
pub enum TranslatorError {
    /// The language of the text could not be found. Set `from`.
    UnknownLanguage,
    /// The device cannot translate the two languages.
    UnsupportedLanguage,
    /// What is missing could not be downloaded: the user refused, the device is
    /// offline, or the browser waits for the user to press something.
    NotDownloaded,
    /// The app is not on screen, where iOS translates.
    Busy,
    /// This device or browser cannot do it.
    Unavailable,
    /// The system failed.
    Failed {
        /// What it reported.
        message: String,
    },
}
