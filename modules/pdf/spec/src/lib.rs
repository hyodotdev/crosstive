//! Spec of the Pdf module: declarations only.

/// Shows PDF files and reads what is in them: PDFKit on iOS, Android's own
/// `PdfRenderer`, and pdf.js on the web. To make a PDF, use
/// `@crosstive/print`.
#[crosstive::module(name = "Pdf", kind = "platform", platforms(android, ios, web))]
pub trait Pdf {
    /// What a file says about itself, and how many pages it has. `uri` is a
    /// `file://` URI, or an `https://` URL, which every call loads again. The
    /// web takes `https://` and `blob:` URLs.
    async fn info(&self, uri: String, password: Option<String>) -> Result<PdfInfo, PdfError>;

    /// The text of one page, which is empty for a scanned one. Read such a
    /// page with `render` and `@crosstive/text-recognition`. The first page
    /// is `0`. Android before 15 needs a recent system update for it, and
    /// throws `Unavailable` without one.
    async fn text(
        &self,
        uri: String,
        page: u32,
        password: Option<String>,
    ) -> Result<String, PdfError>;

    /// Saves one page as a PNG on white in the cache directory. The first page
    /// is `0`.
    async fn render(
        &self,
        uri: String,
        page: u32,
        options: Option<PdfRenderOptions>,
    ) -> Result<PdfImage, PdfError>;
}

/// The pages of a PDF file below each other. The user scrolls and zooms them.
/// Give it a size with `style`.
#[crosstive::view(name = "PdfView", props = PdfViewProps)]
#[crosstive::platforms(android, ios, web)]
pub trait PdfView {
    /// Shows the top of a page. The first page is `0`.
    fn go_to_page(&self, page: u32);

    /// The file is open.
    #[crosstive::event]
    fn loaded(&self) -> PdfInfo;

    /// The file did not open. The view is empty.
    #[crosstive::event]
    fn failed(&self) -> PdfFailure;

    /// Another page fills most of the view.
    #[crosstive::event]
    fn page_changed(&self) -> PdfPosition;

    /// The user tapped a link to an address. The view does not open it. A
    /// link to a page of the file goes there by itself.
    #[crosstive::event]
    fn link_pressed(&self) -> PdfLink;
}

/// Which file a view shows, and how.
#[crosstive::record]
pub struct PdfViewProps {
    /// A `file://` URI or an `https://` URL; `https://` or `blob:` on the web.
    /// A new value opens the new file.
    pub uri: String,
    /// The password that opens the file.
    pub password: Option<String>,
    /// The page to begin with. The first, `0`, unless set.
    pub initial_page: Option<u32>,
    /// Space between the pages, in points. `8` unless set.
    pub page_gap: Option<f64>,
    /// How far the user can zoom in, where `1` fits the width. `4` unless
    /// set, and `1` turns zooming off.
    pub max_zoom: Option<f64>,
}

/// What a PDF file says about itself.
#[crosstive::record]
pub struct PdfInfo {
    /// How many pages it has.
    pub page_count: u32,
    /// The size of the first page as it shows, in points of 1/72 inch.
    pub width: f64,
    /// The height that belongs to `width`.
    pub height: f64,
    /// The title in the file, which Android does not tell.
    pub title: Option<String>,
    /// The author in the file, which Android does not tell.
    pub author: Option<String>,
}

/// How to save a page.
#[crosstive::record]
pub struct PdfRenderOptions {
    /// Longest side of the picture in pixels, 16384 at most. `2048` unless set.
    pub max_size: Option<u32>,
    /// The password that opens the file.
    pub password: Option<String>,
}

/// A page saved as a picture.
#[crosstive::record]
pub struct PdfImage {
    /// `file://` URI of the PNG; a `blob:` URL on the web.
    pub uri: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
}

/// Where the user is in a file.
#[crosstive::record]
pub struct PdfPosition {
    /// The page, where the first is `0`.
    pub page: u32,
    /// How many pages the file has.
    pub page_count: u32,
}

/// A link in a file.
#[crosstive::record]
pub struct PdfLink {
    /// Its address. It comes from the file, so check it before opening it.
    pub url: String,
}

/// Why a view shows no file.
#[crosstive::record]
pub struct PdfFailure {
    /// What went wrong.
    pub reason: PdfFailureReason,
}

/// What kept a view from showing a file.
#[crosstive::enumeration]
pub enum PdfFailureReason {
    /// There is no such file, or the app may not read it.
    NotFound,
    /// The server of an `https://` file could not be reached.
    Network,
    /// The file needs a password, or another one.
    WrongPassword,
    /// The file is not a PDF, or it is damaged.
    Unreadable,
    /// The file has a password, which this Android version cannot open.
    Unavailable,
}

/// Why a Pdf operation failed.
#[crosstive::error]
pub enum PdfError {
    /// There is no such file, or the app may not read it.
    NotFound,
    /// The server of an `https://` file could not be reached.
    Network,
    /// The file needs a password, or another one.
    WrongPassword,
    /// The file is not a PDF, or it is damaged.
    Unreadable,
    /// The file has no page with this number.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// This Android version cannot do it.
    Unavailable,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
