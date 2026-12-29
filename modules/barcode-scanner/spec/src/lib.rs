//! Spec of the BarcodeScanner module: declarations only.

/// Reads QR codes and barcodes, from the camera in a view and from a
/// picture. Reading happens on the device. Implemented in Swift and Kotlin,
/// and in TypeScript on the web, in browsers that can detect barcodes.
#[crosstive::module(
    name = "BarcodeScanner",
    kind = "platform",
    platforms(android, ios, web)
)]
pub trait BarcodeScanner {
    /// Whether this device has a camera, and this browser can read
    /// barcodes.
    async fn is_available(&self) -> bool;

    /// Asks the user for the camera, and returns the answer.
    /// Once the answer is final it returns without asking. Android asks a
    /// second time after a refusal.
    #[crosstive::requires(
        ios = "NSCameraUsageDescription",
        android = "android.permission.CAMERA"
    )]
    async fn request_permission(&self) -> Result<CameraPermission, BarcodeScannerError>;

    /// Whether the app may use the camera, without asking.
    async fn permission(&self) -> CameraPermission;

    /// The codes in a picture: a `file://` or `content://` URI, or on the
    /// web a `blob:` or `https://` URL. The list is empty when it has none.
    /// Looks for every format unless `formats` names some.
    async fn read(
        &self,
        uri: String,
        formats: Option<Vec<BarcodeFormat>>,
    ) -> Result<Vec<Barcode>, BarcodeScannerError>;
}

/// Whether the app may use the camera.
#[crosstive::enumeration]
pub enum CameraPermission {
    /// It may.
    Granted,
    /// The user said no.
    Denied,
    /// The app has not asked, or the browser does not tell.
    NotAsked,
}

/// The picture of the camera, which reads the codes in it. It runs while it
/// is in the screen, the app is in front, and `paused` is not set. The app
/// asks for the camera first, with `request_permission`.
#[crosstive::view(name = "BarcodeScannerView", props = BarcodeScannerViewProps)]
pub trait BarcodeScannerView {
    /// A code came into the picture. One that stays there is reported once;
    /// it is reported again after it was gone for a second.
    #[crosstive::event]
    fn scanned(&self) -> Barcode;

    /// The camera shows its picture.
    #[crosstive::event]
    fn started(&self) -> CameraInfo;

    /// The camera could not start or stopped.
    #[crosstive::event]
    fn failed(&self) -> CameraFailure;
}

/// What a `BarcodeScannerView` looks for, and how.
#[crosstive::record]
pub struct BarcodeScannerViewProps {
    /// The formats to look for. Every one unless set; a short list is
    /// faster.
    pub formats: Option<Vec<BarcodeFormat>>,
    /// The camera to use. `Back` unless set.
    pub side: Option<CameraSide>,
    /// Whether the light is on. Off unless set. Ignored without one.
    pub torch: Option<bool>,
    /// How far the camera zooms in, from `1`. Limited to what it can.
    pub zoom: Option<f64>,
    /// Whether the camera is off, for example while the app shows a result.
    pub paused: Option<bool>,
}

/// A side of the device.
#[crosstive::enumeration]
pub enum CameraSide {
    /// Away from the user.
    Back,
    /// Toward the user.
    Front,
}

/// A kind of code.
#[crosstive::enumeration]
pub enum BarcodeFormat {
    /// QR code.
    Qr,
    /// Aztec, on tickets.
    Aztec,
    /// Data Matrix, on small parts.
    DataMatrix,
    /// PDF417, on boarding passes and licenses.
    Pdf417,
    /// EAN-13, on products. A UPC-A code is one that starts with `0`.
    Ean13,
    /// EAN-8, on small products.
    Ean8,
    /// UPC-E, on small products in North America.
    UpcE,
    /// Code 128, in logistics.
    Code128,
    /// Code 39, in industry.
    Code39,
    /// Code 93, in logistics.
    Code93,
    /// Interleaved 2 of 5, on cartons.
    Itf,
    /// Codabar, in libraries. iOS 15.4 or later in the camera's picture.
    Codabar,
}

/// A code that was read.
#[crosstive::record]
pub struct Barcode {
    /// Its text.
    pub value: String,
    /// Its kind.
    pub format: BarcodeFormat,
    /// Where it is: in points of the view, or in pixels of the picture.
    pub bounds: BarcodeBounds,
}

/// A rectangle, from its top left corner.
#[crosstive::record]
pub struct BarcodeBounds {
    /// Distance from the left.
    pub x: f64,
    /// Distance from the top.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

/// What the running camera can do.
#[crosstive::record]
pub struct CameraInfo {
    /// Whether it has a light.
    pub has_torch: bool,
    /// The most `zoom` can be.
    pub max_zoom: f64,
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
    /// The device has no such camera, or the browser reads no barcodes.
    Unavailable,
    /// Another app has the camera. It starts again by itself where the
    /// system tells when it is free.
    Busy,
    /// Another failure.
    Failed,
}

/// Why a BarcodeScanner operation failed.
#[crosstive::error]
pub enum BarcodeScannerError {
    /// The picture could not be read. Choose another one.
    Unreadable,
    /// The browser cannot read codes, or not these formats. Use another one.
    Unavailable,
    /// The app is not on screen. Return to it, and try again.
    Busy,
    /// Scanning failed. Try again.
    Failed {
        /// What it reported.
        message: String,
    },
}
