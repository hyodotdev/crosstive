//! Spec of the Image module: declarations only.

use std::collections::HashMap;

/// Shows pictures from the network, a file, or the app, and keeps them in a
/// memory and a disk cache. Implemented in Swift and Kotlin, and in
/// TypeScript on the web.
#[crosstive::module(name = "Images", kind = "platform", platforms(android, ios, tvos, web))]
pub trait Images {
    /// Downloads pictures into the cache before they are shown. Returns
    /// whether every one arrived.
    async fn prefetch(&self, sources: Vec<String>, options: PrefetchOptions) -> bool;

    /// The `file://` URI of a picture in the disk cache. `None` when it is
    /// not there.
    #[crosstive::platforms(android, ios, tvos)]
    async fn cache_path(&self, source: String) -> Option<String>;

    /// Bytes the disk cache holds.
    #[crosstive::platforms(android, ios, tvos)]
    async fn disk_cache_size(&self) -> f64;

    /// Empties the memory cache. The system also does so when memory runs
    /// low.
    #[crosstive::platforms(android, ios, tvos)]
    async fn clear_memory_cache(&self);

    /// Empties the disk cache.
    #[crosstive::platforms(android, ios, tvos)]
    async fn clear_disk_cache(&self);
}

/// A picture. Animated pictures (GIF, APNG, WebP) play.
#[crosstive::view(name = "Image", props = ImageProps)]
pub trait Image {
    /// Plays an animated picture from where it stopped. On the web, and for
    /// WebP on Android, it shows where it would be without the stop.
    fn start_animating(&self);

    /// Stops an animated picture on its current frame.
    fn stop_animating(&self);

    /// Loading `source` started.
    #[crosstive::event]
    fn load_started(&self) -> ImageRequest;

    /// More of the picture arrived from the network. The web tells it only
    /// for a picture with `headers`.
    #[crosstive::event]
    fn progressed(&self) -> ImageProgress;

    /// The picture is on screen.
    #[crosstive::event]
    fn loaded(&self) -> ImageLoad;

    /// The picture could not be loaded, or `source` is not a URI. The
    /// placeholder stays.
    #[crosstive::event]
    fn failed(&self) -> ImageFailure;
}

/// What an image shows.
#[crosstive::record]
pub struct ImageProps {
    /// The picture: an `https://`, `file://`, or `data:` URI, or the `uri`
    /// React Native's `Image.resolveAssetSource` gives for a picture of the
    /// app. Nothing shows while it is `None`.
    pub source: Option<String>,
    /// HTTP headers sent with the request, such as `Authorization`.
    pub headers: Option<HashMap<String, String>>,
    /// A picture shown until `source` has loaded, as for `source`. It
    /// should be one that loads at once: of the app, or cached.
    pub placeholder: Option<String>,
    /// A BlurHash shown until `source` has loaded, when `placeholder` is
    /// not set.
    pub blurhash: Option<String>,
    /// How the picture fits the view. `Cover` unless set.
    pub content_fit: Option<ContentFit>,
    /// Which part of the picture stays in view when it is cropped, and
    /// where it sits when it is smaller. `Center` unless set.
    pub content_position: Option<ContentPosition>,
    /// Milliseconds the picture takes to fade in over the placeholder.
    /// `0` unless set. A picture from the memory cache does not fade.
    pub transition_ms: Option<u32>,
    /// A list item shown again for another picture starts empty when this
    /// differs from before, and keeps the old picture until the new one
    /// loads when it is the same.
    pub recycling_key: Option<String>,
    /// How soon this picture loads among others. `Normal` unless set.
    pub priority: Option<ImagePriority>,
    /// Where the picture is kept. `Disk` unless set. The web's browser
    /// decides itself, except for `CachePolicy::None` with
    /// `headers`.
    pub cache_policy: Option<CachePolicy>,
    /// Draws every opaque pixel in this color, as `#RRGGBB` or
    /// `#RRGGBBAA`, for a one-color icon. Any other text is ignored. A still
    /// picture only on iOS.
    pub tint_color: Option<String>,
    /// Blurs the picture by this radius, in points. A still picture only
    /// on iOS, and on Android before 12.
    pub blur_radius: Option<f64>,
    /// Whether an animated picture plays when it loads or this changes.
    /// `true` unless set.
    pub autoplays: Option<bool>,
    /// Whether a picture larger than the view is decoded at the view's
    /// size, which saves memory. `true` unless set. No effect on the web.
    pub downscale: Option<bool>,
    /// What a screen reader says for the picture.
    pub description: Option<String>,
}

/// How a picture fits its view.
#[crosstive::enumeration]
pub enum ContentFit {
    /// Fills the view and crops what does not fit.
    Cover,
    /// Shows the whole picture, with empty space beside it.
    Contain,
    /// Stretches to the view's size.
    Fill,
    /// Keeps the picture's own size: one pixel of it for each point.
    None,
    /// As `Contain`, and never larger than the picture's own size.
    ScaleDown,
}

/// A place in the view.
#[crosstive::enumeration]
pub enum ContentPosition {
    /// The middle.
    Center,
    /// The middle of the top edge.
    Top,
    /// The middle of the bottom edge.
    Bottom,
    /// The middle of the left edge.
    Left,
    /// The middle of the right edge.
    Right,
    /// The top left corner.
    TopLeft,
    /// The top right corner.
    TopRight,
    /// The bottom left corner.
    BottomLeft,
    /// The bottom right corner.
    BottomRight,
}

/// How soon a picture loads.
#[crosstive::enumeration]
pub enum ImagePriority {
    /// After the others, as for a picture far down a list.
    Low,
    /// In the order asked.
    Normal,
    /// Before the others, as for the picture the screen is about.
    High,
}

/// Where a picture is kept after it loads.
#[crosstive::enumeration]
pub enum CachePolicy {
    /// In memory while the app runs, and on disk.
    Disk,
    /// In memory while the app runs.
    Memory,
    /// Nowhere: it loads again each time.
    None,
}

/// How `prefetch` loads.
#[crosstive::record]
pub struct PrefetchOptions {
    /// HTTP headers sent with each request.
    pub headers: Option<HashMap<String, String>>,
    /// Where the pictures are kept. `Disk` unless set. The web's browser
    /// decides itself, except for `CachePolicy::None` with
    /// `headers`.
    pub cache_policy: Option<CachePolicy>,
}

/// A picture that started loading.
#[crosstive::record]
pub struct ImageRequest {
    /// The `source` asked for.
    pub source: String,
}

/// How much of a picture has arrived.
#[crosstive::record]
pub struct ImageProgress {
    /// The `source` asked for.
    pub source: String,
    /// Bytes received.
    pub bytes: f64,
    /// Bytes in all, or `None` when the server does not say.
    pub total: Option<f64>,
}

/// A picture that loaded.
#[crosstive::record]
pub struct ImageLoad {
    /// The `source` asked for.
    pub source: String,
    /// Width of the picture as stored, upright, in pixels.
    pub width: u32,
    /// Height of the picture as stored, upright, in pixels.
    pub height: u32,
    /// Where it came from.
    pub from: ImageOrigin,
    /// Whether it has more than one frame.
    pub animated: bool,
}

/// Where a loaded picture came from.
#[crosstive::enumeration]
pub enum ImageOrigin {
    /// The memory cache.
    Memory,
    /// The disk cache.
    Disk,
    /// The network, a file, or the app.
    Source,
}

/// A picture that did not load.
#[crosstive::record]
pub struct ImageFailure {
    /// The `source` asked for.
    pub source: String,
    /// What went wrong.
    pub message: String,
}
