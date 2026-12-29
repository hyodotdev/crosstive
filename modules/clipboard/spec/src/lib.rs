//! Spec of the Clipboard module: declarations only.

/// Reads and writes the system clipboard: text, HTML, and one picture.
/// Implemented in Swift and Kotlin, and in TypeScript on the web. Apple TV
/// has no clipboard.
#[crosstive::module(name = "Clipboard", kind = "platform", platforms(android, ios, web))]
pub trait Clipboard {
    /// The text on the clipboard, or `None` when it holds none. iOS asks the
    /// user whether the app may paste, unless the user copied it in this
    /// app; Android shows that the app read the clipboard.
    async fn text(&self) -> Result<Option<String>, ClipboardError>;

    /// Puts text on the clipboard, replacing what it holds.
    async fn set_text(&self, text: String, options: CopyOptions) -> Result<(), ClipboardError>;

    /// The HTML on the clipboard, or `None` when it holds none.
    async fn html(&self) -> Result<Option<String>, ClipboardError>;

    /// Puts HTML on the clipboard with the text an app that reads no HTML
    /// pastes instead.
    async fn set_html(
        &self,
        html: String,
        text: String,
        options: CopyOptions,
    ) -> Result<(), ClipboardError>;

    /// The picture on the clipboard as a PNG file in the cache directory, or
    /// `None` when it holds none.
    async fn image(&self) -> Result<Option<ClipboardImage>, ClipboardError>;

    /// Puts the picture of a `file://` URI on the clipboard.
    async fn set_image(&self, uri: String, options: CopyOptions) -> Result<(), ClipboardError>;

    /// What the clipboard holds, without reading it: the user is not asked
    /// and sees nothing.
    async fn contents(&self) -> Result<ClipboardContents, ClipboardError>;

    /// Empties the clipboard.
    async fn clear(&self) -> Result<(), ClipboardError>;

    /// The clipboard changed while the app was in front. It carries no
    /// content: read it when the user asks to paste.
    #[crosstive::platforms(android, ios)]
    #[crosstive::event]
    fn changed(&self) -> ClipboardContents;
}

/// How a value is copied.
#[crosstive::record]
pub struct CopyOptions {
    /// Whether it is a secret, such as a password: Android 13 and later hide
    /// it in the preview they show, and iOS keeps it off the user's other
    /// devices. `false` unless set.
    pub sensitive: Option<bool>,
    /// Milliseconds after which iOS removes it. Android and the web keep it.
    pub expires_after_ms_ios: Option<f64>,
}

/// What kinds of content the clipboard holds.
#[crosstive::record]
pub struct ClipboardContents {
    /// Whether it holds text.
    pub text: bool,
    /// Whether it holds HTML.
    pub html: bool,
    /// Whether it holds a picture.
    pub image: bool,
}

/// A picture read from the clipboard.
#[crosstive::record]
pub struct ClipboardImage {
    /// The `file://` URI of the PNG file; a `blob:` URL on the web.
    pub uri: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
}

/// Why a Clipboard operation failed.
#[crosstive::error]
pub enum ClipboardError {
    /// The user did not let the app paste, or the app is not in front: Android
    /// and browsers give the clipboard only to the app the user looks at.
    PermissionDenied,
    /// The file is missing or is not a picture.
    Unreadable,
    /// `expires_after_ms_ios` is below `0`.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// This browser has no clipboard for pages.
    Unavailable,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
