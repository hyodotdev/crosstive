//! Spec of the Print module: declarations only.

/// Prints a page or a file with the system's print screen, and makes a PDF
/// from HTML. Implemented in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "Print", kind = "platform", platforms(android, ios, web))]
pub trait Print {
    /// Opens the print screen for HTML. Returns whether the user printed it
    /// or saved it; a browser does not tell and returns `None`. Scripts in
    /// the HTML do not run.
    async fn html(&self, html: String, options: PrintOptions) -> Result<Option<bool>, PrintError>;

    /// Opens the print screen for a PDF or a picture: a `file://` URI, or a
    /// `blob:` or `https://` URL on the web. Returns what `html` returns.
    async fn file(&self, uri: String, options: PrintOptions) -> Result<Option<bool>, PrintError>;

    /// Makes a PDF from HTML, without a screen, in the cache directory.
    /// Pictures and styles the HTML links to are loaded first.
    #[crosstive::platforms(android, ios)]
    async fn pdf(&self, html: String, options: PdfOptions) -> Result<PdfFile, PrintError>;
}

/// How to print.
#[crosstive::record]
pub struct PrintOptions {
    /// Name of the job, which becomes the name of a saved PDF. The app's
    /// name unless set. A browser uses it as the title of the page.
    pub name: Option<String>,
    /// Whether the page starts on its side. The user can change it. Upright
    /// unless set.
    pub landscape: Option<bool>,
}

/// The name and pages of a PDF. Lengths are in points, 72 to an inch.
#[crosstive::record]
pub struct PdfOptions {
    /// Name of the file, which people see who get it, without `.pdf`. The
    /// app's name unless set. A character a file name cannot have becomes `-`.
    pub name: Option<String>,
    /// Width of a page. `595`, A4, unless set.
    pub width: Option<f64>,
    /// Height of a page. `842`, A4, unless set.
    pub height: Option<f64>,
    /// Space on every side. `36`, half an inch, unless set.
    pub margin: Option<f64>,
}

/// A PDF that was made.
#[crosstive::record]
pub struct PdfFile {
    /// `file://` URI in the cache directory.
    pub uri: String,
    /// How many pages it has.
    pub pages: u32,
}

/// Why a Print operation failed.
#[crosstive::error]
pub enum PrintError {
    /// This device or browser cannot print. Use another one.
    Unavailable,
    /// Close the open print screen, or return to the app, and try again.
    Busy,
    /// The file could not be read. Choose a PDF without a password, or a picture.
    Unreadable,
    /// The page size does not work. Use smaller margins, and sides of 14,400
    /// points at most.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// Printing failed. Try again.
    Failed {
        /// What it reported.
        message: String,
    },
}
