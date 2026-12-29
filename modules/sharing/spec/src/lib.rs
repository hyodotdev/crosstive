//! Spec of the Sharing module: declarations only.

/// Opens the system's share sheet with text, a link, or files. Implemented
/// in Swift and Kotlin, and in TypeScript on the web with the Web Share API.
#[crosstive::module(name = "Sharing", kind = "platform", platforms(android, ios, web))]
pub trait Sharing {
    /// Shows the share sheet and waits until it closes. At least one of
    /// `text`, `url`, and `files` must be set.
    async fn share(&self, content: ShareContent) -> Result<ShareResult, SharingError>;

    /// Whether `share` would accept this content: `false` when it is
    /// empty, a file is missing, or `url` is not a URL. A browser may also
    /// refuse files.
    async fn can_share(&self, content: ShareContent) -> bool;
}

/// What to share.
#[crosstive::record]
pub struct ShareContent {
    /// Text, such as a message.
    pub text: Option<String>,
    /// A link. Apps that take a link show its preview.
    pub url: Option<String>,
    /// `file://` URIs of files to share, such as a picture another module
    /// returned. On the web, URLs the page can fetch, such as `blob:`.
    pub files: Option<Vec<String>>,
    /// The MIME type of the files, such as `application/pdf`, for a file
    /// whose name does not tell it. Android offers the apps that take this
    /// type. `share` rejects text that is not a MIME type with
    /// `InvalidInput`.
    pub mime_type: Option<String>,
    /// The title Android shows above the sheet, and the subject of an
    /// email on both platforms.
    pub title: Option<String>,
    /// Where the sheet points on an iPad, which shows it as a popover.
    /// The middle of the screen unless set.
    pub anchor: Option<ShareAnchor>,
}

/// A rectangle on screen, in points from the window's top left corner.
#[crosstive::record]
pub struct ShareAnchor {
    /// Left edge.
    pub x: f64,
    /// Top edge.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

/// How the share sheet closed.
#[crosstive::record]
pub struct ShareResult {
    /// Whether the user chose a target and it finished. Android reports
    /// that a target was chosen, not that it finished.
    pub completed: bool,
    /// The target the user chose: an activity type on iOS, such as
    /// `com.apple.UIKit.activity.Message`, and a component name on Android.
    /// `None` when they closed the sheet without choosing, on the web, and
    /// for the sheet's own actions on Android, such as copying. iOS also
    /// names a target the user opened and then cancelled.
    pub target: Option<String>,
}

/// Why a Sharing operation failed.
#[crosstive::error]
pub enum SharingError {
    /// The app is not on screen, or a share sheet is already open.
    Busy,
    /// The content is empty, or a URI, `url`, or `mime_type` is not in its
    /// form.
    InvalidInput {
        /// What is wrong with it.
        message: String,
    },
    /// A file is missing, or the app cannot read it.
    Unreadable {
        /// Which one, and why.
        message: String,
    },
    /// The browser cannot share this content, or shares only right after the
    /// user's tap.
    Unavailable,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
