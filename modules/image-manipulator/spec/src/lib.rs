//! Spec of the ImageManipulator module: declarations only.

/// Re-encodes pictures, so an app uploads a small file instead of the
/// original. Implemented in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "ImageManipulator", kind = "platform")]
pub trait ImageManipulator {
    /// Writes the picture at `uri` as a JPEG into the cache directory, or the
    /// page's memory on the web, at most `max_width` pixels wide and never
    /// enlarged. `quality` is from `0.0` to
    /// `1.0`. The picture is turned upright, and what the original says about
    /// itself, such as where it was taken, is left out.
    async fn resize(
        &self,
        uri: String,
        max_width: u32,
        quality: f32,
    ) -> Result<ImageFile, ImageManipulatorError>;
}

/// A picture the module wrote.
#[crosstive::record]
pub struct ImageFile {
    /// `file://` URI of the file; a `blob:` URL on the web.
    pub uri: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
}

/// Why an ImageManipulator operation failed.
#[crosstive::error]
pub enum ImageManipulatorError {
    /// The file is missing or is not a picture.
    Unreadable,
    /// The result could not be written.
    Failed {
        /// What the operating system or the browser reported.
        message: String,
    },
}
