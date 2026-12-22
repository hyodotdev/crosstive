//! Spec of the MediaLibrary module.

/// Reads the photos and videos in the device's photo library, adds to it, and deletes from it.
/// Implemented in Swift and Kotlin; browsers have no photo library.
#[crosstive::module(
    name = "MediaLibrary",
    kind = "platform",
    platforms(android, ios, tvos)
)]
pub trait MediaLibrary {
    /// Asks for the photos and videos the first time and returns the access the
    /// user gave. Later calls return it without asking.
    #[crosstive::requires(
        ios = "NSPhotoLibraryUsageDescription",
        android = "android.permission.READ_MEDIA_IMAGES",
        android = "android.permission.READ_EXTERNAL_STORAGE"
    )]
    async fn request_permission(&self) -> Result<PhotoAccess, MediaLibraryError>;

    /// Up to `limit` photos the app may read, newest first, after skipping
    /// the first `offset`.
    async fn photos(&self, offset: u32, limit: u32) -> Result<Vec<Photo>, MediaLibraryError>;

    /// Up to `limit` videos the app may read, newest first, after skipping
    /// the first `offset`. An Android app declares
    /// `android.permission.READ_MEDIA_VIDEO` itself; without it this fails on
    /// Android 13 and later.
    async fn videos(&self, offset: u32, limit: u32)
    -> Result<Vec<LibraryVideo>, MediaLibraryError>;

    /// A JPEG of the photo, or of a picture in the video, scaled to fit `size`
    /// pixels on its longer side, as a `file://` URI an `Image` shows. The
    /// copy lives in the cache directory.
    async fn thumbnail(&self, id: String, size: u32) -> Result<String, MediaLibraryError>;

    /// Adds a copy of a photo or a video, given by its `file://` URI, and
    /// returns its ID. Asks to add to the library the first time, which is
    /// a smaller permission than reading it. With an album, iOS asks to read
    /// the library instead and needs access to all of it.
    #[crosstive::requires(
        ios = "NSPhotoLibraryAddUsageDescription",
        ios = "NSPhotoLibraryUsageDescription",
        android = "android.permission.WRITE_EXTERNAL_STORAGE"
    )]
    #[crosstive::platforms(android, ios)]
    async fn save(&self, uri: String, options: SaveOptions) -> Result<String, MediaLibraryError>;

    /// Deletes the photos and videos with these IDs after the system asked the
    /// user. Returns whether all of them are gone; `false` means the user
    /// declined. Android 9 and older delete without asking.
    #[crosstive::requires(android = "android.permission.WRITE_EXTERNAL_STORAGE")]
    #[crosstive::platforms(android, ios)]
    async fn remove(&self, ids: Vec<String>) -> Result<bool, MediaLibraryError>;
}

/// Where `save` puts a photo or a video.
#[crosstive::record]
pub struct SaveOptions {
    /// Name of the album to add it to. The album is created when it is missing.
    pub album: Option<String>,
}

/// The access the user gave to the photos and videos.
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
    /// When it was taken or added, in seconds since 1970, not milliseconds:
    /// `new Date(photo.created * 1000)`.
    pub created: f64,
}

/// A video in the library.
#[crosstive::record]
pub struct LibraryVideo {
    /// Identifies the video on this device.
    pub id: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
    /// When it was taken or added, in seconds since 1970, as for a photo.
    pub created: f64,
    /// Length in milliseconds.
    pub duration_ms: f64,
}

/// Why a MediaLibrary operation failed.
#[crosstive::error]
pub enum MediaLibraryError {
    /// The user did not allow the photos and videos.
    PermissionDenied,
    /// No photo or video the app may read has this ID.
    NotFound,
    /// The file to save is not a photo or a video that can be read.
    Unreadable,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
