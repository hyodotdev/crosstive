//! Spec of the TextRecognition module: declarations only.

/// Reads the text in a picture, on the device. Implemented in Swift with
/// Vision, and in Kotlin with ML Kit, whose models Google Play services
/// downloads at the first `read`.
#[crosstive::module(
    name = "TextRecognition",
    kind = "platform",
    platforms(android, ios, tvos)
)]
pub trait TextRecognition {
    /// The text in a picture: a `file://` URI, or a `content://` one on
    /// Android. The result is empty when it has none.
    async fn read(
        &self,
        uri: String,
        options: Option<ReadOptions>,
    ) -> Result<RecognizedText, TextRecognitionError>;

    /// The languages `read` knows, as BCP 47 tags such as `ko-KR` or `en`.
    async fn languages(&self) -> Vec<String>;
}

/// How to read.
#[crosstive::record]
pub struct ReadOptions {
    /// The languages the text may be in, as BCP 47 tags with or without a
    /// region, the likeliest first. Those of the device unless set. Android
    /// reads Latin letters, and those of the first language that has others,
    /// such as `ko`.
    pub languages: Option<Vec<String>>,
}

/// The text of a picture.
#[crosstive::record]
pub struct RecognizedText {
    /// All of it, with a line break between lines.
    pub text: String,
    /// The lines, in the order one reads them.
    pub lines: Vec<TextLine>,
}

/// One line of text.
#[crosstive::record]
pub struct TextLine {
    /// Its text.
    pub text: String,
    /// How sure the reader is, from `0` to `1`.
    pub confidence: f64,
    /// Where it is.
    pub frame: TextFrame,
}

/// A place in the picture as it is shown, in pixels from its top left corner.
#[crosstive::record]
pub struct TextFrame {
    /// From the left.
    pub x: f64,
    /// From the top.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

/// Why a picture could not be read.
#[crosstive::error]
pub enum TextRecognitionError {
    /// There is no picture at the URI, or it cannot be opened.
    Unreadable,
    /// None of the languages is one of `languages`.
    UnsupportedLanguage,
    /// Android has to download the reader first, and could not: the device is
    /// offline.
    Network,
    /// The device has no Google Play services, which bring the reader.
    Unavailable,
    /// Reading failed.
    Failed {
        /// What the system reported.
        message: String,
    },
}
