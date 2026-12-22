//! Spec of the MediaLibrary module.

/// Reads the photos in the device's photo library and adds to it. Implemented in Swift and
/// Kotlin; browsers have no photo library.
#[crosstive::module(
    name = "MediaLibrary",
    kind = "platform",
    platforms(android, ios, tvos)
)]
pub trait MediaLibrary {
    /// Asks for the photos the first time and returns the access the user
    /// gave. Later calls return it without asking.
    #[crosstive::requires(
        ios = "NSPhotoLibraryUsageDescription",
        android = "android.permission.READ_MEDIA_IMAGES",
        android = "android.permission.READ_EXTERNAL_STORAGE"
    )]
    async fn request_permission(&self) -> Result<PhotoAccess, MediaLibraryError>;

    /// Up to `limit` photos the app may read, newest first, after skipping
    /// the first `offset`.
    async fn photos(&self, offset: u32, limit: u32) -> Result<Vec<Photo>, MediaLibraryError>;

    /// A JPEG of the photo scaled to fit `size` pixels on its longer side, as
    /// a `file://` URI an `Image` shows. The copy lives in the cache
    /// directory.
    async fn thumbnail(&self, id: String, size: u32) -> Result<String, MediaLibraryError>;

    /// Adds a copy of a photo or a video, given by its `file://` URI, and
    /// returns its ID. Asks to add to the library the first time, which is
    /// a smaller permission than reading it.
    #[crosstive::requires(
        ios = "NSPhotoLibraryAddUsageDescription",
        android = "android.permission.WRITE_EXTERNAL_STORAGE"
    )]
    #[crosstive::platforms(android, ios)]
    async fn save(&self, uri: String) -> Result<String, MediaLibraryError>;
}

/// The access the user gave to the photos.
#[crosstive::enumeration]
pub enum PhotoAccess {
    /// Every photo.
    Granted,
    /// Only the photos the user chose.
    Limited,
    /// No photo.
    Denied,
}

/// A photo in the library.
#[crosstive::record]
pub struct Photo {
    /// Identifies the photo on this device.
    pub id: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
    /// When it was taken or added, in seconds since 1970.
    pub created: f64,
}

/// Why a MediaLibrary operation failed.
#[crosstive::error]
pub enum MediaLibraryError {
    /// The user did not allow the photos.
    PermissionDenied,
    /// No photo the app may read has this id.
    NotFound,
    /// The file to save is not a photo or a video that can be read.
    Unreadable,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
