//! Spec of the ScreenOrientation module: declarations only.

/// Reads which way the screen is turned and limits the ways it may turn.
/// Implemented in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(
    name = "ScreenOrientation",
    kind = "platform",
    platforms(android, ios, web)
)]
pub trait ScreenOrientation {
    /// Which way the screen is turned now.
    async fn orientation(&self) -> Orientation;

    /// Limits the screen to `lock` and turns it there, until `unlock` or
    /// another `lock`. It can only narrow what `crosstive.json` allows on
    /// iOS. A browser locks only in full screen, and some never.
    async fn lock(&self, lock: OrientationLock) -> Result<(), ScreenOrientationError>;

    /// Whether `lock` would accept this lock on this device now.
    async fn supports(&self, lock: OrientationLock) -> bool;

    /// Gives the screen back the ways `crosstive.json` allows.
    async fn unlock(&self) -> Result<(), ScreenOrientationError>;

    /// The lock in effect, or `None` when the app set none.
    async fn current_lock(&self) -> Option<OrientationLock>;

    /// The screen turned.
    #[crosstive::event]
    fn changed(&self) -> OrientationChange;
}

/// A way the screen is turned.
#[crosstive::enumeration]
pub enum Orientation {
    /// Upright.
    Portrait,
    /// Upside down.
    PortraitDown,
    /// On its side, with the top of the device to the left.
    LandscapeLeft,
    /// On its side, with the top of the device to the right.
    LandscapeRight,
}

/// The ways a screen may turn.
#[crosstive::enumeration]
pub enum OrientationLock {
    /// Upright only.
    Portrait,
    /// Upside down only.
    PortraitDown,
    /// Upright or upside down.
    AnyPortrait,
    /// On its side, top to the left.
    LandscapeLeft,
    /// On its side, top to the right.
    LandscapeRight,
    /// On either side.
    AnyLandscape,
    /// Every way but upside down. A browser has no such lock.
    AllButDown,
    /// Every way.
    All,
}

/// A new orientation.
#[crosstive::record]
pub struct OrientationChange {
    /// Which way the screen is turned now.
    pub orientation: Orientation,
}

/// Why a ScreenOrientation operation failed.
#[crosstive::error]
pub enum ScreenOrientationError {
    /// The app is not on screen.
    Busy,
    /// The device or the app's configuration does not allow this lock, as
    /// on an iPad that shows apps side by side, or the browser has no
    /// lock.
    Unsupported,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
