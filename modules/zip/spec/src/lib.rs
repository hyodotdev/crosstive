//! Spec of the Zip module: declarations only.

/// Makes and opens ZIP files. Implemented in Rust, so that every platform
/// writes and reads the same file. Files are named by their `file://` URI.
#[crosstive::module(name = "Zip", kind = "rust")]
pub trait Zip {
    /// Writes files and directories into a new ZIP file at `to`, replacing one
    /// that is there. Each keeps its name. A directory whose URI ends in `/`
    /// gives only what is in it.
    async fn pack(
        &self,
        from: Vec<String>,
        to: String,
        options: Option<PackOptions>,
    ) -> Result<(), ZipError>;

    /// Writes what is in the ZIP file into the directory `to`, which is made
    /// when it is missing. A file that is there already is replaced.
    async fn unpack(
        &self,
        from: String,
        to: String,
        options: Option<UnpackOptions>,
    ) -> Result<(), ZipError>;

    /// What is in the ZIP file, in its order. Needs no password.
    async fn list(&self, from: String) -> Result<Vec<ZipEntry>, ZipError>;

    /// The bytes of one file in the ZIP file, by its name in `list`.
    async fn read(
        &self,
        from: String,
        name: String,
        password: Option<String>,
    ) -> Result<Vec<u8>, ZipError>;

    /// How far `pack` and `unpack` are.
    #[crosstive::event]
    fn progressed(&self) -> ZipProgress;
}

/// How to pack.
#[crosstive::record]
pub struct PackOptions {
    /// Locks the files with this password and AES-256. The names stay
    /// readable. No password unless set.
    pub password: Option<String>,
    /// How hard to compress, from `0`, which only stores, to `9`, the slowest
    /// and smallest. A higher number counts as `9`. `6` unless set.
    pub level: Option<u32>,
}

/// How to unpack.
#[crosstive::record]
pub struct UnpackOptions {
    /// The password of the files.
    pub password: Option<String>,
    /// The most bytes to write. A small ZIP file from someone else can hold
    /// more than the device has room for. No limit unless set.
    pub max_bytes: Option<f64>,
}

/// One file or directory in a ZIP file.
#[crosstive::record]
pub struct ZipEntry {
    /// Its path in the ZIP file, such as `photos/beach.jpg`.
    pub name: String,
    /// Whether it is a directory.
    pub is_directory: bool,
    /// Size in bytes once unpacked.
    pub size: f64,
    /// Size in bytes in the ZIP file.
    pub compressed_size: f64,
    /// Whether it needs a password.
    pub encrypted: bool,
}

/// How far a call is.
#[crosstive::record]
pub struct ZipProgress {
    /// URI of the ZIP file, as it was given.
    pub uri: String,
    /// Bytes done, of the files as they are unpacked.
    pub bytes: f64,
    /// Bytes in all.
    pub total: f64,
}

/// Why a call failed.
#[crosstive::error]
pub enum ZipError {
    /// The argument is not a `file://` URI or an absolute path.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// There is no file or directory at the URI, or no such name in the ZIP
    /// file.
    NotFound,
    /// The app may not read or write there.
    PermissionDenied,
    /// The file is not a ZIP file, is damaged, or uses a format the module does
    /// not read.
    Unreadable,
    /// The files need a password, and it is missing or wrong.
    WrongPassword,
    /// The files are larger than `max_bytes`. What was written before stays.
    TooLarge,
    /// The operating system reported another failure, such as a full disk.
    Failed {
        /// What the operating system reported.
        message: String,
    },
}
