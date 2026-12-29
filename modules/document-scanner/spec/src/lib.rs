//! Spec of the DocumentScanner module: declarations only.

/// Turns paper into pictures and a PDF, with the system's own scanner: it
/// finds the edges, straightens the page, and removes shadows. Implemented in
/// Swift with VisionKit, and in Kotlin with the scanner of Google Play
/// services.
#[crosstive::module(name = "DocumentScanner", kind = "platform", platforms(android, ios))]
pub trait DocumentScanner {
    /// Whether this device can scan. `false` on the iOS simulator, and on
    /// Android without Google Play services or with too little memory.
    async fn is_available(&self) -> bool;

    /// Opens the scanner and returns the pages, or `None` when the user left
    /// it. Asks for the camera itself. The files are in the app's cache, so
    /// move what the app keeps.
    #[crosstive::requires(ios = "NSCameraUsageDescription")]
    async fn scan(
        &self,
        options: Option<ScanOptions>,
    ) -> Result<Option<ScannedDocument>, DocumentScannerError>;
}

/// How to scan.
#[crosstive::record]
pub struct ScanOptions {
    /// Whether to also make one PDF of all pages. `false` unless set.
    pub pdf: Option<bool>,
    /// The most pages to return, at least one. iOS lets the user scan more and
    /// leaves out the pages after it. No limit unless set.
    pub page_limit: Option<u32>,
    /// Whether the user can also take a page from their photos. iOS never
    /// offers it. `false` unless set.
    pub gallery_android: Option<bool>,
}

/// What the user scanned.
#[crosstive::record]
pub struct ScannedDocument {
    /// The pages, in order.
    pub pages: Vec<ScannedPage>,
    /// `file://` URI of the PDF, when the options asked for it.
    pub pdf_uri: Option<String>,
}

/// One page.
#[crosstive::record]
pub struct ScannedPage {
    /// `file://` URI of the JPEG.
    pub uri: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
}

/// Why a scan failed.
#[crosstive::error]
pub enum DocumentScannerError {
    /// The scanner is already open, or the app is not on screen.
    Busy,
    /// The user does not allow the app to use the camera. iOS only: on
    /// Android the scanner is not part of the app.
    PermissionDenied,
    /// This device cannot scan: see `is_available`.
    Unavailable,
    /// The scanner failed, or a page could not be saved.
    Failed {
        /// What the system reported.
        message: String,
    },
}
