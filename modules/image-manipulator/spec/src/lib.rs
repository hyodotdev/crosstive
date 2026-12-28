//! Spec of the ImageManipulator module: declarations only.

/// Makes changed copies of pictures: smaller, cropped, turned, mirrored, or in
/// another format. Implemented in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "ImageManipulator", kind = "platform")]
pub trait ImageManipulator {
    /// Writes the picture at `uri`, a `file://` URI or on the web any URL the
    /// page can read, as a JPEG into the cache directory, or the page's memory
    /// on the web, at most `max_width` pixels wide and never enlarged.
    /// `quality` is from `0.0` to `1.0`. The picture is turned upright, and
    /// what the original says about itself, such as where it was taken, is left
    /// out.
    async fn resize(
        &self,
        uri: String,
        max_width: u32,
        quality: f32,
    ) -> Result<ImageFile, ImageManipulatorError>;

    /// Applies `steps` in order to the picture at `uri`, which is what `resize`
    /// takes, and writes the result into the cache directory, or the page's
    /// memory on the web. Each step works on what the one before it made, and
    /// the first one on the picture turned upright. Without steps only the
    /// format changes. What the original says about itself is left out.
    async fn edit(
        &self,
        uri: String,
        steps: Vec<EditStep>,
        options: EditOptions,
    ) -> Result<ImageFile, ImageManipulatorError>;
}

/// One change to a picture. Lengths are in pixels.
#[crosstive::enumeration]
pub enum EditStep {
    /// Keeps only a part of the picture.
    Crop {
        /// Pixels cut off on the left.
        x: u32,
        /// Pixels cut off at the top.
        y: u32,
        /// Width of the part.
        width: u32,
        /// Height of the part.
        height: u32,
    },
    /// Turns the picture clockwise. Unless `degrees` is a multiple of 90, the
    /// result is larger, so that the corners fit.
    Rotate {
        /// How far. A negative number turns it the other way.
        degrees: f64,
    },
    /// Mirrors the picture.
    Flip {
        /// Along which direction.
        direction: FlipDirection,
    },
    /// Makes the picture this size, also larger. With one length, the other one
    /// follows; with both, the picture is stretched to fit.
    Resize {
        /// Width of the result, up to 16384.
        width: Option<u32>,
        /// Height of the result, up to 16384.
        height: Option<u32>,
    },
}

/// A direction to mirror a picture in.
#[crosstive::enumeration]
pub enum FlipDirection {
    /// Left becomes right, as in a mirror.
    Horizontal,
    /// Top becomes bottom.
    Vertical,
}

/// How `edit` writes its result.
#[crosstive::record]
pub struct EditOptions {
    /// The format of the file. Without it, `Jpeg`.
    pub format: Option<ImageFormat>,
    /// From `0.0` to `1.0`, for `Jpeg` and `Webp`. Without it, `0.8`.
    pub quality: Option<f32>,
}

/// A format of a picture file.
#[crosstive::enumeration]
pub enum ImageFormat {
    /// The smallest file for a photo. Transparent parts become white.
    Jpeg,
    /// Without loss, and with transparency.
    Png,
    /// Smaller than both, with transparency. Android and most browsers write
    /// it; Apple's platforms and Safari do not.
    Webp,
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
    /// A step of `edit` cannot be done, such as a part outside of the picture.
    InvalidStep {
        /// Which step, and why.
        message: String,
    },
    /// This device cannot write the format.
    UnsupportedFormat,
    /// The result could not be written.
    Failed {
        /// What the operating system or the browser reported.
        message: String,
    },
}
