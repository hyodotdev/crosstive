//! Spec of the ScreenCapture module: declarations only.

/// Keeps the screen out of screenshots and recordings, and tells the app
/// when the user takes one. Implemented in Swift and Kotlin.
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
    async fn recording(&self) -> bool;

    /// The user took a screenshot. Android sends it from Android 14 on.
    #[crosstive::event]
    fn screenshot_taken(&self) -> Screenshot;

    /// A recording or mirroring of the screen started or stopped. Android
    /// sends it from Android 15 on.
    #[crosstive::event]
    fn recording_changed(&self) -> RecordingChange;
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
