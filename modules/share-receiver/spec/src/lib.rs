//! Spec of the ShareReceiver module: declarations only.

/// Puts the app in the share sheet of other apps, and hands it what they
/// share. Implemented in Swift and Kotlin.
#[crosstive::module(name = "ShareReceiver", kind = "platform", platforms(android, ios))]
pub trait ShareReceiver {
    /// The user shared something to the app from another one. The first
    /// listener also receives what started the app.
    #[crosstive::event]
    fn received(&self) -> ReceivedShare;
}

/// What another app shared. At least one of `url`, `text`, and `files` holds
/// something.
#[crosstive::record]
pub struct ReceivedShare {
    /// The link, alone or the first one in the text.
    pub url: Option<String>,
    /// The text, unless it is only the link.
    pub text: Option<String>,
    /// A title the other app gave, such as the name of the page.
    pub title: Option<String>,
    /// The files, copied into the app's cache directory.
    pub files: Vec<ReceivedFile>,
    /// How many files the other app offered but the app could not read.
    pub unreadable_files: u32,
}

/// A file another app shared.
#[crosstive::record]
pub struct ReceivedFile {
    /// The copy, as a `file://` URI. It is deleted a day later, so move what
    /// the app keeps.
    pub uri: String,
    /// Its name with the extension.
    pub name: String,
    /// Its MIME type, when the system tells.
    pub mime_type: Option<String>,
    /// Its size in bytes.
    pub size: f64,
}
