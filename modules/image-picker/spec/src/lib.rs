//! Spec of the ImagePicker module: declarations only.

/// Lets the user choose photos and videos with the system's own picker, which
/// needs no permission: the app receives only what they chose. Implemented in
/// Swift and Kotlin, and in TypeScript on the web. Apple TV has no picker.
#[crosstive::module(name = "ImagePicker", kind = "platform", platforms(android, ios, web))]
pub trait ImagePicker {
    /// Shows the picker and returns copies of what the user chose, in the
    /// order they chose it. The list is empty when they closed the picker.
    /// A browser lists files in its own order, and only those up to `limit`
    /// are returned.
    async fn pick(&self, options: PickOptions) -> Result<Vec<Asset>, ImagePickerError>;

    /// Shows the picker for one photo, then lets the user crop it. Returns
    /// nothing when they closed either. iOS always crops a square; Android
    /// and the web crop to `aspect`.
    async fn pick_cropped(&self, aspect: Aspect) -> Result<Option<Asset>, ImagePickerError>;

    /// Opens the system's camera for one photo or video and returns it, or
    /// nothing when the user closed it. Asks for the camera the first time.
    /// It is not added to the photo library.
    #[crosstive::requires(ios = "NSCameraUsageDescription", ios = "NSMicrophoneUsageDescription")]
    #[crosstive::platforms(android, ios)]
    async fn capture(&self, options: CaptureOptions) -> Result<Option<Asset>, ImagePickerError>;

    /// Returns what the user chose or took when Android ended the app while a
    /// picker or the camera was open, so the call that opened it never
    /// answered. Returns it once, and an empty list when nothing is waiting.
    /// Call it when the app starts.
    #[crosstive::platforms(android)]
    async fn pending_result_android(&self) -> Result<Vec<Asset>, ImagePickerError>;
}

/// What the user may choose.
#[crosstive::record]
pub struct PickOptions {
    /// Photos, videos, or both. `Images` unless set.
    pub media: Option<PickedMedia>,
    /// The most they may choose, `1` unless set. `0` means no limit.
    pub limit: Option<u32>,
}

/// What the camera takes.
#[crosstive::record]
pub struct CaptureOptions {
    /// A photo or a video. `AssetKind::Image` unless set.
    pub kind: Option<AssetKind>,
    /// The camera that opens first. `Back` unless set. Android apps may ignore
    /// it.
    pub side: Option<CameraSide>,
    /// The longest video, in milliseconds. The system's limit unless set.
    pub max_duration_ms: Option<f64>,
}

/// A camera of the device.
#[crosstive::enumeration]
pub enum CameraSide {
    /// The one that faces away from the user.
    Back,
    /// The one that faces the user.
    Front,
}

/// What the picker offers.
#[crosstive::enumeration]
pub enum PickedMedia {
    /// Photos only.
    Images,
    /// Videos only.
    Videos,
    /// Photos and videos.
    ImagesAndVideos,
    /// Photos that move, each with its video in `video_uri`: Live Photos on
    /// iOS. Android and the web offer every photo, and find the video in a
    /// Motion Photo.
    LivePhotos,
}

/// Width and height of a crop, relative to each other.
#[crosstive::record]
pub struct Aspect {
    /// Width, such as `4`.
    pub width: u32,
    /// Height, such as `3`.
    pub height: u32,
}

/// Whether an asset is a photo or a video.
#[crosstive::enumeration]
pub enum AssetKind {
    /// A photo.
    Image,
    /// A video.
    Video,
}

/// A copy of a photo or video the user chose, in the cache directory, or in
/// the page's memory on the web.
#[crosstive::record]
pub struct Asset {
    /// `file://` URI of the copy; a `blob:` URL on the web.
    pub uri: String,
    /// Whether it is a photo or a video.
    pub kind: AssetKind,
    /// Width in pixels as shown, after rotation.
    pub width: u32,
    /// Height in pixels as shown, after rotation.
    pub height: u32,
    /// Length of a video in milliseconds.
    pub duration_ms: Option<f64>,
    /// URI of the video of a photo that moves, for `@crosstive/live-photos`.
    /// Only `LivePhotos` looks for it.
    pub video_uri: Option<String>,
}

/// Why an ImagePicker operation failed.
#[crosstive::error]
pub enum ImagePickerError {
    /// The app is not on screen, or another picker is open.
    Busy,
    /// The user did not allow the camera.
    PermissionDenied,
    /// The device has no camera or no app for it.
    Unavailable,
    /// The chosen file could not be read, or Android lost it on the way.
    Failed {
        /// What the operating system or the browser reported.
        message: String,
    },
}
