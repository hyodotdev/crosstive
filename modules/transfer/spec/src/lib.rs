//! Spec of the Transfer module: declarations only.

use std::collections::HashMap;

/// Downloads to a file and uploads a file, without loading it into
/// JavaScript, with progress and cancel. The app names each transfer with
/// an ID of its own. A transfer ends with the app, and the system may pause
/// one while the app is in the background. Implemented in Swift and Kotlin,
/// and in TypeScript on the web.
#[crosstive::module(
    name = "Transfer",
    kind = "platform",
    platforms(android, ios, tvos, web)
)]
pub trait Transfer {
    /// Downloads a URL to a file, replacing it once the whole file has
    /// arrived. `to` is a `file://` URI in a directory that exists. An
    /// answer with a status outside 200 to 299 writes no file and rejects
    /// with `HttpStatus`.
    async fn download(
        &self,
        id: String,
        url: String,
        to: String,
        options: DownloadOptions,
    ) -> Result<Downloaded, TransferError>;

    /// Uploads a file and returns the server's answer, whatever its status.
    /// Without `field` the body is the file; with it, a form with the file
    /// in that field.
    async fn upload(
        &self,
        id: String,
        uri: String,
        url: String,
        options: UploadOptions,
    ) -> Result<UploadAnswer, TransferError>;

    /// Stops a transfer, which rejects with `Cancelled`. A download whose
    /// file is being put in place still succeeds. Does nothing when no
    /// transfer has this ID.
    async fn cancel(&self, id: String);

    /// A part of a transfer is done. At most ten times a second for each,
    /// and once when it is complete. None comes after the transfer has
    /// succeeded or failed.
    #[crosstive::event]
    fn progressed(&self) -> TransferProgress;
}

/// How to download.
#[crosstive::record]
pub struct DownloadOptions {
    /// Headers of the request.
    pub headers: Option<HashMap<String, String>>,
    /// Milliseconds without any data after which it fails. `60000` unless
    /// set; `0` turns it off.
    pub timeout_ms: Option<u32>,
    /// Whether to keep what arrived when the download fails, is cancelled,
    /// or ends with the app. The next download of this URL to this file
    /// that sets it goes on from there, if the server allows it. In a
    /// browser it starts again.
    pub resume: Option<bool>,
}

/// How to upload.
#[crosstive::record]
pub struct UploadOptions {
    /// `POST` unless set; `PUT` or `PATCH`.
    pub method: Option<UploadMethod>,
    /// Headers of the request.
    pub headers: Option<HashMap<String, String>>,
    /// Name of the form's field that holds the file.
    pub field: Option<String>,
    /// Other fields of the form. Only with `field`.
    pub fields: Option<HashMap<String, String>>,
    /// Name the form gives the file. Its own unless set.
    pub file_name: Option<String>,
    /// Type of the file, such as `image/jpeg`. From its name unless set.
    pub mime_type: Option<String>,
    /// Milliseconds without any data after which it fails. `60000` unless
    /// set; `0` turns it off.
    pub timeout_ms: Option<u32>,
}

/// The method of an upload.
#[crosstive::enumeration]
pub enum UploadMethod {
    /// `POST`.
    Post,
    /// `PUT`.
    Put,
    /// `PATCH`.
    Patch,
}

/// A file that was downloaded.
#[crosstive::record]
pub struct Downloaded {
    /// `file://` URI of the file.
    pub uri: String,
    /// Size in bytes.
    pub size: f64,
    /// Status of the answer: `206` when the server sent only the rest.
    pub status: u32,
    /// Headers of the answer, with names in lowercase. A browser shows only
    /// those the server exposes.
    pub headers: HashMap<String, String>,
}

/// What the server answered to an upload.
#[crosstive::record]
pub struct UploadAnswer {
    /// Status of the answer.
    pub status: u32,
    /// Headers of the answer, with names in lowercase. A browser shows only
    /// those the server exposes.
    pub headers: HashMap<String, String>,
    /// Body of the answer, as text.
    pub body: String,
}

/// How far a transfer is.
#[crosstive::record]
pub struct TransferProgress {
    /// The transfer.
    pub id: String,
    /// Bytes that are done, with those an earlier download kept.
    pub bytes: f64,
    /// Bytes in total, or nothing when the server did not tell.
    pub total: Option<f64>,
}

/// Why a Transfer operation failed.
#[crosstive::error]
pub enum TransferError {
    /// The transfer was cancelled.
    Cancelled,
    /// A transfer with this ID is running, or, except in a browser, one with
    /// `resume` that downloads the same URL to the same file.
    Busy,
    /// A URL is not `http://` or `https://`, a header is malformed,
    /// `fields` is set without `field`, or `resume` with a `Range` header.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The file to upload cannot be read.
    FileUnreadable,
    /// The file to download to cannot be written.
    FileUnwritable {
        /// What the operating system reported.
        message: String,
    },
    /// The server answered the download with a status outside 200 to 299.
    HttpStatus {
        /// The status.
        status: u32,
    },
    /// The transfer timed out: no data moved for `timeout_ms`.
    TimedOut,
    /// The server could not be reached, or the connection broke. In a
    /// browser, also when the server does not allow the site.
    Network {
        /// What was reported.
        message: String,
    },
}
