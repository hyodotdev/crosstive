//! Spec of the VideoThumbnails module: declarations only.

/// Makes a picture from one frame of a video. Implemented in Swift and
/// Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "VideoThumbnails", kind = "platform")]
pub trait VideoThumbnails {
    /// Saves a key frame near a time as a JPEG in the cache directory.
    /// `uri` is a `file://` URI or an `https://` URL. A browser reads a
    /// video of another site only when that site allows it.
    async fn generate(
        &self,
        uri: String,
        options: ThumbnailOptions,
    ) -> Result<Thumbnail, VideoThumbnailsError>;
}

/// Which frame to take and how to save it.
#[crosstive::record]
pub struct ThumbnailOptions {
    /// Where the frame is, in milliseconds from the start. The first frame
    /// when missing, and one near the end for a time past it.
    pub position_ms: Option<f64>,
    /// Longest side of the picture in pixels. The video's own size when
    /// missing.
    pub max_size: Option<u32>,
    /// JPEG quality from `0` to `1`. `0.8` when missing.
    pub quality: Option<f64>,
}

/// A saved frame.
#[crosstive::record]
pub struct Thumbnail {
    /// `file://` URI of the JPEG; a `blob:` URL on the web.
    pub uri: String,
    /// Width in pixels as shown, after rotation.
    pub width: u32,
    /// Height in pixels as shown, after rotation.
    pub height: u32,
}

/// Why a VideoThumbnails operation failed.
#[crosstive::error]
pub enum VideoThumbnailsError {
    /// The video could not be opened, or it has no picture.
    Unreadable,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
