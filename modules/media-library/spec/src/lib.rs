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
    async fn request_permission(&self) -> Result<MediaLibraryPermission, MediaLibraryError>;

    /// Returns the access without asking.
    async fn permission(&self) -> MediaLibraryPermission;

    /// The photos the app may read, newest first.
    async fn photos(&self, options: PageOptions) -> Result<Vec<Photo>, MediaLibraryError>;

    /// The videos the app may read, newest first. An Android app declares
    /// `android.permission.READ_MEDIA_VIDEO` itself; without it this fails on
    /// Android 13 and later.
    async fn videos(&self, options: PageOptions) -> Result<Vec<LibraryVideo>, MediaLibraryError>;

    /// A JPEG of the photo, or of a picture in the video, scaled to fit `size`
    /// pixels on its longer side, as a `file://` URI an `Image` shows. The
    /// system may delete the copy.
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

/// Which part of the library to return.
#[crosstive::record]
pub struct PageOptions {
    /// How many of the newest to skip. `0` unless set.
    pub offset: Option<u32>,
    /// The most to return. `50` unless set.
    pub limit: Option<u32>,
}

/// Where `save` puts a photo or a video.
#[crosstive::record]
pub struct SaveOptions {
    /// Name of the album to add it to. The album is created when it is missing.
    pub album: Option<String>,
}

/// The access the user gave to the photos and videos.
#[crosstive::enumeration]
pub enum MediaLibraryPermission {
    /// Every photo.
    Granted,
    /// Only the photos the user chose.
    Limited,
    /// No photo.
    Denied,
    /// The user was not asked yet.
    NotAsked,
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
    /// When it was taken or added, in milliseconds since 1970. Nothing when
    /// the library does not know.
    pub created_at: Option<f64>,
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
    /// When it was taken or added, in milliseconds since 1970. Nothing when
    /// the library does not know.
    pub created_at: Option<f64>,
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
    /// The file to save, or the photo of a thumbnail, cannot be read.
    Unreadable,
    /// The app is not on screen, where the system asks the user.
    Busy,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
