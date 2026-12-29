//! Spec of the Camera module: declarations only.

/// Shows the camera inside the app, takes photos, and records videos.
/// Implemented in Swift with AVFoundation, in Kotlin with CameraX, and in
/// TypeScript on the web. One camera runs at a time, so the members act on
/// the `CameraView` in the screen.
#[crosstive::module(name = "Camera", kind = "platform", platforms(android, ios, web))]
pub trait Camera {
    /// The cameras of this device, the one a `CameraView` uses first at the
    /// front of each side. The list is empty without a camera, and in a
    /// browser until the user allowed the camera.
    async fn cameras(&self) -> Vec<CameraDevice>;

    /// Asks the user for the camera, and returns the answer. Once the answer
    /// is final it returns without asking. Android asks a second time after a
    /// refusal.
    #[crosstive::requires(
        ios = "NSCameraUsageDescription",
        android = "android.permission.CAMERA"
    )]
    async fn request_permission(&self) -> Result<CameraPermission, CameraError>;

    /// Whether the app may use the camera, without asking.
    async fn permission(&self) -> CameraPermission;

    /// Asks the user for the microphone, which a video with sound needs, and
    /// returns the answer.
    #[crosstive::requires(
        ios = "NSMicrophoneUsageDescription",
        android = "android.permission.RECORD_AUDIO"
    )]
    async fn request_microphone_permission(&self) -> Result<CameraPermission, CameraError>;

    /// Whether the app may use the microphone, without asking.
    async fn microphone_permission(&self) -> CameraPermission;

    /// Takes a photo and returns the JPEG file, upright. The system
    /// may delete the file, so move what the app keeps.
    async fn take_photo(&self, options: Option<PhotoOptions>) -> Result<Photo, CameraError>;

    /// Records until `stop_recording`, or a limit of `options`, and returns
    /// the file. A recording that ends because the app or the view goes away
    /// returns what it has. The view needs the mode `Video`.
    async fn record(&self, options: Option<RecordOptions>) -> Result<Recording, CameraError>;

    /// Ends the recording, whose `record` then returns. Does nothing without
    /// one.
    fn stop_recording(&self);

    /// Holds the recording, which goes on with `resume_recording`. Does
    /// nothing without one, and before iOS 18.
    fn pause_recording(&self);

    /// Goes on with a recording that is held.
    fn resume_recording(&self);

    /// Focuses and measures the light at a point of the view, in points from
    /// its top left corner, until the picture changes, or for 5 seconds on
    /// Android. Does nothing where the camera cannot.
    fn focus(&self, x: f64, y: f64);
}

/// The picture of the camera. It runs while it is in the screen, the app is
/// in front, and `paused` is not set. The app asks for the camera first, with
/// `request_permission`.
#[crosstive::view(name = "CameraView", props = CameraViewProps)]
pub trait CameraView {
    /// The camera shows its picture, and photos can be taken.
    #[crosstive::event]
    fn started(&self) -> CameraInfo;

    /// The camera could not start or stopped.
    #[crosstive::event]
    fn failed(&self) -> CameraFailure;
}

/// What a `CameraView` shows.
#[crosstive::record]
pub struct CameraViewProps {
    /// The side to look at. `Back` unless set.
    pub side: Option<CameraSide>,
    /// The `id` of one camera of `cameras`, in place of `side`.
    pub camera_id: Option<String>,
    /// Whether the app takes photos or videos. `CameraMode::Photo` unless
    /// set. Both have photos; only `Video` records.
    pub mode: Option<CameraMode>,
    /// The flash for photos. `Off` unless set. Browsers have none.
    pub flash: Option<FlashMode>,
    /// Whether the light stays on. Off unless set. Ignored without one.
    pub torch: Option<bool>,
    /// How far the camera zooms in, within what its `CameraInfo` tells. `1`
    /// unless set.
    pub zoom: Option<f64>,
    /// How much brighter or darker than measured, in steps of exposure, such
    /// as `-1`. Limited to what the camera can.
    pub exposure: Option<f64>,
    /// How the picture fills the view. `Cover` unless set.
    pub content_fit: Option<PreviewFit>,
    /// Whether photos and videos of the front camera are mirrored, as the
    /// view shows them. On the web only photos. Off unless set.
    pub mirrored: Option<bool>,
    /// The JPEG quality of photos, from `0` to `1`. `0.9` unless set.
    pub photo_quality: Option<f64>,
    /// The most pixels of a video's height. `Fhd` unless set.
    pub video_quality: Option<VideoQuality>,
    /// Whether the camera is off, for example while the app shows a photo.
    pub paused: Option<bool>,
}

/// Whether the app may use the camera or the microphone.
#[crosstive::enumeration]
pub enum CameraPermission {
    /// It may.
    Granted,
    /// The user said no.
    Denied,
    /// The app has not asked, or the browser does not tell.
    NotAsked,
}

/// A side of the device.
#[crosstive::enumeration]
pub enum CameraSide {
    /// Away from the user.
    Back,
    /// Toward the user.
    Front,
    /// Connected by a cable, or continuing from an iPhone. The web takes it
    /// as `Back`.
    External,
}

/// What a `CameraView` is for.
#[crosstive::enumeration]
pub enum CameraMode {
    /// Photos, in the camera's usual size.
    Photo,
    /// Videos, and photos in the size of the video on iOS.
    Video,
}

/// When the flash fires.
#[crosstive::enumeration]
pub enum FlashMode {
    /// Never.
    Off,
    /// For every photo.
    On,
    /// In the dark.
    Auto,
}

/// How a picture fills the view.
#[crosstive::enumeration]
pub enum PreviewFit {
    /// It fills the view, and its edges may be cut off.
    Cover,
    /// All of it is seen, with bars beside it.
    Contain,
}

/// The size of a video.
#[crosstive::enumeration]
pub enum VideoQuality {
    /// 480 lines.
    Sd,
    /// 720 lines.
    Hd,
    /// 1080 lines.
    Fhd,
    /// 2160 lines. A camera without it uses the next smaller one.
    Uhd,
}

/// A camera of the device.
#[crosstive::record]
pub struct CameraDevice {
    /// What `camera_id` of a `CameraView` takes.
    pub id: String,
    /// Its name, for the user. Android has none, and tells its side.
    pub name: String,
    /// The side it looks at.
    pub side: CameraSide,
}

/// What the running camera can do.
#[crosstive::record]
pub struct CameraInfo {
    /// Whether it has a light.
    pub has_torch: bool,
    /// The least `zoom` can be. Under `1` with a wide lens.
    pub min_zoom: f64,
    /// The most `zoom` can be.
    pub max_zoom: f64,
}

/// How to take a photo.
#[crosstive::record]
pub struct PhotoOptions {
    /// Whether the system plays its shutter sound. On unless set. It always
    /// does before iOS 18 and in some countries, and never on the web.
    pub sound: Option<bool>,
}

/// A photo.
#[crosstive::record]
pub struct Photo {
    /// The file. On the web a `blob:` URL.
    pub uri: String,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
}

/// How to record a video.
#[crosstive::record]
pub struct RecordOptions {
    /// Whether to record no sound, which needs no microphone. Off unless set.
    pub muted: Option<bool>,
    /// The longest it may be, in milliseconds. No limit unless set.
    pub max_duration_ms: Option<f64>,
    /// The most bytes the file may have. No limit unless set.
    pub max_bytes: Option<f64>,
}

/// A recorded video.
#[crosstive::record]
pub struct Recording {
    /// The file: an MP4 on Android, a QuickTime movie on iOS, and on the web a
    /// `blob:` URL in the browser's format.
    pub uri: String,
    /// Its length in milliseconds.
    pub duration_ms: f64,
}

/// Why the camera does not run.
#[crosstive::record]
pub struct CameraFailure {
    /// What kind of failure it is.
    pub reason: CameraFailureReason,
    /// What the operating system or the browser reported.
    pub message: String,
}

/// A kind of camera failure.
#[crosstive::enumeration]
pub enum CameraFailureReason {
    /// The user did not allow the camera, or the app did not ask.
    PermissionDenied,
    /// The device has no such camera.
    Unavailable,
    /// Another app has the camera. It starts again by itself where the
    /// system tells when it is free.
    Busy,
    /// Another failure.
    Failed,
}

/// Why a Camera operation failed.
#[crosstive::error]
pub enum CameraError {
    /// No `CameraView` runs. Wait for its `started`.
    NotRunning,
    /// The app may not use the microphone. Ask with
    /// `request_microphone_permission`, or record with `muted`.
    PermissionDenied,
    /// A photo or a recording is in progress, or the app is not on screen.
    Busy,
    /// `record` needs the mode `Video`.
    WrongMode,
    /// A browser lets only a page served over HTTPS use the camera.
    Unavailable,
    /// The camera reported a failure. Try again.
    Failed {
        /// What it reported.
        message: String,
    },
}
