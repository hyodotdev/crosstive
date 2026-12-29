//! Spec of the FileSystem module: declarations only.

/// Reads and writes files of the app. Implemented once in Rust. A location
/// is a `file://` URI, such as the ones other modules return, or a path. On
/// the web the browser stores the files of the document directory, and the
/// cache directory lasts as long as the page.
#[crosstive::module(name = "FileSystem", kind = "rust")]
pub trait FileSystem {
    /// `file://` URI of the directory for files the app keeps. It ends in `/`.
    fn document_directory(&self) -> String;

    /// `file://` URI of the directory the system may clear at any time. It
    /// ends in `/`.
    fn cache_directory(&self) -> String;

    /// What is at a location, or nothing when nothing is there.
    async fn info(&self, uri: String) -> Result<Option<FileInfo>, FileSystemError>;

    /// The names of what a directory holds, in alphabetical order. A name goes
    /// into a URI through `encodeURIComponent`.
    async fn list(&self, uri: String) -> Result<Vec<String>, FileSystemError>;

    /// Reads a file as UTF-8 text.
    async fn read_text(&self, uri: String) -> Result<String, FileSystemError>;

    /// Reads a file as bytes.
    async fn read_bytes(&self, uri: String) -> Result<Vec<u8>, FileSystemError>;

    /// Writes text as UTF-8, replacing the file. The directory must exist.
    async fn write_text(&self, uri: String, text: String) -> Result<(), FileSystemError>;

    /// Writes bytes, replacing the file. The directory must exist.
    async fn write_bytes(&self, uri: String, bytes: Vec<u8>) -> Result<(), FileSystemError>;

    /// Creates a directory and the directories above it. Does nothing when
    /// it exists.
    async fn make_directory(&self, uri: String) -> Result<(), FileSystemError>;

    /// Copies a file, replacing what is at `to`.
    async fn copy(&self, from: String, to: String) -> Result<(), FileSystemError>;

    /// Moves or renames a file or a directory, replacing a file at `to`.
    async fn rename(&self, from: String, to: String) -> Result<(), FileSystemError>;

    /// Deletes a file, or a directory with everything in it. Does nothing
    /// when nothing is there.
    async fn remove(&self, uri: String) -> Result<(), FileSystemError>;
}

/// A file or a directory.
#[crosstive::record]
pub struct FileInfo {
    /// Whether it is a directory.
    pub is_directory: bool,
    /// Size in bytes; `0` for a directory.
    pub size: f64,
    /// When it last changed, in milliseconds since 1970. Nothing when the
    /// system does not know, as for a directory in a browser.
    pub modified_at: Option<f64>,
}

/// Why a FileSystem operation failed.
#[crosstive::error]
pub enum FileSystemError {
    /// Nothing is at the location, or a directory above it is missing.
    NotFound,
    /// The app may not read or write there.
    PermissionDenied,
    /// The location is not a `file://` URI or a path.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The file is not UTF-8 text.
    NotText,
    /// The operating system reported another failure, such as for a location
    /// below a file.
    Failed {
        /// What it reported.
        message: String,
    },
}
