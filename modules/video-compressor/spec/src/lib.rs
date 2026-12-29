//! Spec of the VideoCompressor module: declarations only.

/// Makes a video file smaller before an upload. Implemented in Swift and
/// Kotlin with the encoders of the device. A browser has no video encoder
/// every browser supports, and Apple TV picks no videos.
#[crosstive::module(name = "VideoCompressor", kind = "platform", platforms(android, ios))]
pub trait VideoCompressor {
    /// Size, length, and file size of a video at a `file://` URI.
    async fn metadata(&self, uri: String) -> Result<VideoMetadata, VideoCompressorError>;

    /// Encodes the video at a `file://` URI again as H.264 and AAC in an MP4
    /// file in the cache directory, and returns it. Returns the video
    /// unchanged when it is already within the limits. One video is
    /// compressed at a time.
    async fn compress(
        &self,
        uri: String,
        options: CompressOptions,
    ) -> Result<VideoMetadata, VideoCompressorError>;

    /// Stops the compression that runs; `compress` then fails with
    /// `Cancelled`. Does nothing when none runs.
    fn cancel(&self);

    /// Emits a few times a second while a video is compressed.
    #[crosstive::event]
    fn progressed(&self) -> CompressProgress;
}

/// How small to make a video.
#[crosstive::record]
pub struct CompressOptions {
    /// Longest side in pixels. `1280` when missing. A smaller video keeps
    /// its size.
    pub max_size: Option<u32>,
    /// Video bits per second. Chosen from the size when missing.
    pub bitrate: Option<u32>,
    /// A file smaller than this many bytes is returned unchanged.
    pub skip_below_bytes: Option<f64>,
}

/// A video file.
#[crosstive::record]
pub struct VideoMetadata {
    /// `file://` URI of the video.
    pub uri: String,
    /// Width in pixels as shown, after rotation.
    pub width: u32,
    /// Height in pixels as shown, after rotation.
    pub height: u32,
    /// Length in milliseconds.
    pub duration_ms: f64,
    /// File size in bytes.
    pub size: f64,
}

/// How far a compression is.
#[crosstive::record]
pub struct CompressProgress {
    /// From `0` to `1`.
    pub progress: f64,
}

/// Why a VideoCompressor operation failed.
#[crosstive::error]
pub enum VideoCompressorError {
    /// The file could not be opened, or it has no video.
    Unreadable,
    /// Another video is being compressed.
    Busy,
    /// `cancel` stopped the compression.
    Cancelled,
    /// The encoder reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
