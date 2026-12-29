//! Spec of the Composer module: declarations only.

/// Opens the system's screen for an email or a text message, filled in, for
/// the user to send. The app sends nothing by itself and needs no
/// permission. Implemented in Swift and Kotlin.
#[crosstive::module(name = "Composer", kind = "platform", platforms(android, ios))]
pub trait Composer {
    /// Whether the device has an app that writes email, with an account on
    /// iOS.
    async fn can_send_mail(&self) -> bool;

    /// Whether the device can send text messages.
    async fn can_send_text(&self) -> bool;

    /// Opens an email and waits until the user is done with it.
    async fn mail(&self, mail: Mail) -> Result<ComposeResult, ComposerError>;

    /// Opens a text message and waits until the user is done with it.
    async fn text(&self, message: TextMessage) -> Result<ComposeResult, ComposerError>;
}

/// An email to write.
#[crosstive::record]
pub struct Mail {
    /// Addresses it goes to.
    pub to: Option<Vec<String>>,
    /// Addresses that get a copy.
    pub cc: Option<Vec<String>>,
    /// Addresses that get a copy the others do not see.
    pub bcc: Option<Vec<String>>,
    /// Subject.
    pub subject: Option<String>,
    /// Text.
    pub body: Option<String>,
    /// Whether `body` is HTML. Many Android apps show its text only.
    pub html: Option<bool>,
    /// `file://` URIs of files to attach.
    pub attachments: Option<Vec<String>>,
}

/// A text message to write.
#[crosstive::record]
pub struct TextMessage {
    /// Phone numbers it goes to.
    pub to: Option<Vec<String>>,
    /// Text.
    pub body: Option<String>,
    /// `file://` URIs of files to attach.
    pub attachments: Option<Vec<String>>,
}

/// What the user did.
#[crosstive::enumeration]
pub enum ComposeResult {
    /// Sent it, or put it in the outbox.
    Sent,
    /// Kept it as a draft.
    Saved,
    /// Closed it.
    Cancelled,
    /// Came back to the app. Android does not tell what they did.
    Unknown,
}

/// Why a Composer operation failed.
#[crosstive::error]
pub enum ComposerError {
    /// No app on the device can write it.
    Unavailable,
    /// The app is not on screen, or another one is open.
    Busy,
    /// An attachment is not a `file://` URI.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// An attachment is missing, or the app cannot read it.
    Unreadable {
        /// Which one, and why.
        message: String,
    },
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
