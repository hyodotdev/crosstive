//! Spec of the LivePhotos module: declarations only.

/// Shows photos that move: Live Photos of an iPhone and Motion Photos of an
/// Android phone. Implemented in Swift with PhotosUI, in Kotlin, and in
/// TypeScript on the web. `@crosstive/image-picker` lets the user choose one.
#[crosstive::module(name = "LivePhotos", kind = "platform", platforms(android, ios, web))]
pub trait LivePhotos {}

/// One photo, which plays its video while the user presses it. Give it a size
/// with `style`.
#[crosstive::view(name = "LivePhotoView", props = LivePhotoViewProps)]
#[crosstive::platforms(android, ios, web)]
pub trait LivePhotoView {
    /// Plays the photo once, without a press.
    fn play(&self);

    /// Shows the still photo again.
    fn stop(&self);

    /// The photo shows, and can play.
    #[crosstive::event]
    fn loaded(&self);

    /// The photo cannot play.
    #[crosstive::event]
    fn failed(&self) -> LivePhotoFailure;

    /// It began to play.
    #[crosstive::event]
    fn started(&self);

    /// It played to its end, or the user let go of it.
    #[crosstive::event]
    fn ended(&self);
}

/// What a view shows, and how.
#[crosstive::record]
pub struct LivePhotoViewProps {
    /// The still photo: a `file://` URI, or an `https://` or `blob:` URL on
    /// the web.
    pub photo_uri: String,
    /// The video that belongs to it, at an address of the same kinds. On iOS
    /// both must be the files of one Live Photo, unchanged.
    pub video_uri: String,
    /// How the photo fills the view. `Contain` unless set.
    pub content_fit: Option<LivePhotoFit>,
    /// Plays without its sound. It has sound unless set.
    pub muted: Option<bool>,
    /// Whether a press plays it. It does unless set to `false`.
    pub plays_on_press: Option<bool>,
}

/// How a photo fills a view of another shape.
#[crosstive::enumeration]
pub enum LivePhotoFit {
    /// All of it shows, with empty space beside it.
    Contain,
    /// It fills the view, and what is too much is cut off.
    Cover,
}

/// Why a photo cannot play.
#[crosstive::record]
pub struct LivePhotoFailure {
    /// What went wrong.
    pub reason: LivePhotoFailureReason,
}

/// What kept a photo from playing.
#[crosstive::enumeration]
pub enum LivePhotoFailureReason {
    /// The app cannot read one of the files. When only the video is missing,
    /// the photo shows.
    NotFound,
    /// A file is damaged, or on iOS the two do not belong together.
    Unreadable,
}
