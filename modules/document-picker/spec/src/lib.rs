//! Spec of the DocumentPicker module: declarations only.

/// Lets the user choose files from the device and its cloud drives, and a
/// place to save one. Implemented in Swift and Kotlin, and in TypeScript
/// on the web.
#[crosstive::module(
    name = "DocumentPicker",
    kind = "platform",
    platforms(android, ios, web)
)]
pub trait DocumentPicker {
    /// Shows the system's file browser and returns what the user chose.
    /// The list is empty when they cancelled.
    async fn pick(&self, options: PickOptions) -> Result<Vec<PickedDocument>, DocumentPickerError>;

    /// Shows the system's file browser for a place to save a copy of the
    /// file at `uri`, such as a PDF the app made. Returns whether the user
    /// saved it.
    #[crosstive::platforms(android, ios)]
    async fn save(&self, uri: String, options: SaveOptions) -> Result<bool, DocumentPickerError>;
}

/// What `pick` offers.
#[crosstive::record]
pub struct PickOptions {
    /// MIME types the user can choose, such as `application/pdf` or
    /// `image/*`. Every file unless set.
    pub types: Option<Vec<String>>,
    /// Whether the user can choose more than one. `false` unless set.
    pub multiple: Option<bool>,
    /// Whether each file is copied into the app's cache, so `uri` is a
    /// `file://` URI that stays readable. `true` unless set. Without the
    /// copy the URI is the system's own and may stop working when the app
    /// restarts. The next `pick` that returns files removes the copy.
    pub copy: Option<bool>,
}

/// How `save` runs.
#[crosstive::record]
pub struct SaveOptions {
    /// The name offered to the user. The file's own name unless set.
    pub name: Option<String>,
    /// The MIME type of the file. Told from its name unless set.
    pub mime_type: Option<String>,
}

/// A file the user chose.
#[crosstive::record]
pub struct PickedDocument {
    /// Where to read it: a `file://` URI when copied, else the system's
    /// URI. On the web a `blob:` URL.
    pub uri: String,
    /// Its name with the extension.
    pub name: String,
    /// Its size in bytes, when the system tells.
    pub size: Option<f64>,
    /// Its MIME type, when the system tells.
    pub mime_type: Option<String>,
    /// When it was last changed, in milliseconds since 1970, when the
    /// system tells.
    pub modified_at: Option<f64>,
}

/// Why a DocumentPicker operation failed.
#[crosstive::error]
pub enum DocumentPickerError {
    /// The app is not on screen, or a file browser is already open.
    Busy,
    /// A MIME type is malformed, or the file to save is not a `file://` URI.
    InvalidInput {
        /// What is wrong.
        message: String,
    },
    /// The file to save is missing, or the app cannot read it.
    Unreadable,
    /// The device has no file browser, or the browser opens one only from
    /// the user's tap.
    Unavailable,
    /// A chosen file could not be read or copied.
    Failed {
        /// What the system reported.
        message: String,
    },
}
