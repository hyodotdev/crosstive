//! Spec of the ScreenCapture module: declarations only.

/// Keeps the screen out of screenshots and recordings, tells the app when
/// the user takes one, and draws a view of the app into a picture. Implemented in Swift and Kotlin.
#[crosstive::module(name = "ScreenCapture", kind = "platform", platforms(android, ios))]
pub trait ScreenCapture {
    /// Hides the app's screen until every tag is allowed again, as for a
    /// screen with a card number. Each part of the app uses its own `tag`.
    /// Android keeps the screen out of screenshots, recordings, and the
    /// app switcher. iOS cannot block a screenshot: it shows the launch
    /// screen in the app switcher and while the screen is recorded or
    /// mirrored.
    async fn prevent(&self, tag: String);

    /// Ends `prevent` for `tag`. Does nothing when it was not prevented.
    async fn allow(&self, tag: String);

    /// The tags that prevent capture now, in the order they were prevented.
    async fn prevented_tags(&self) -> Vec<String>;

    /// Whether the screen is being recorded or mirrored now. Android
    /// answers from Android 15 on and `false` before.
    async fn is_recording(&self) -> bool;

    /// Draws one view of the app, or all of it, into a picture file in the
    /// cache directory. `prevent` does not stop it. What the system draws
    /// outside of the app's own drawing stays blank: a video, a map, a web
    /// page, or a camera.
    async fn capture(&self, options: CaptureOptions) -> Result<CapturedImage, ScreenCaptureError>;

    /// The user took a screenshot. Android sends it from Android 14 on.
    #[crosstive::event]
    fn screenshot_taken(&self) -> Screenshot;

    /// A recording or mirroring of the screen started or stopped. Android
    /// sends it from Android 15 on.
    #[crosstive::event]
    fn recording_changed(&self) -> RecordingChange;
}

/// What `capture` draws, and how it writes the file.
#[crosstive::record]
pub struct CaptureOptions {
    /// The `nativeID` of the view to draw. A part of it that is scrolled out
    /// of the screen is drawn too. Without it, the app's whole window.
    pub view: Option<String>,
    /// The format of the file. `Png` unless set.
    pub format: Option<CaptureFormat>,
    /// Quality of a JPEG from `0.0` to `1.0`. `0.9` unless set.
    pub quality: Option<f32>,
}

/// A format of a picture file.
#[crosstive::enumeration]
pub enum CaptureFormat {
    /// Without loss, and transparent where the view is.
    Png,
    /// A smaller file for a view with photos. Transparent parts become
    /// white.
    Jpeg,
}

/// A picture of a view.
#[crosstive::record]
pub struct CapturedImage {
    /// `file://` URI of the file.
    pub uri: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
}

/// Why `capture` failed.
#[crosstive::error]
pub enum ScreenCaptureError {
    /// The app is not on screen.
    Busy,
    /// No view on the screen has this `nativeID`.
    NotFound,
    /// The view could not be drawn, or the file not written.
    Failed {
        /// What went wrong.
        message: String,
    },
}

/// A screenshot the user took.
#[crosstive::record]
pub struct Screenshot {
    /// When, in milliseconds since 1970.
    pub taken_at: f64,
}

/// Whether the screen is being recorded.
#[crosstive::record]
pub struct RecordingChange {
    /// `true` while a recording or mirroring runs.
    pub recording: bool,
}
