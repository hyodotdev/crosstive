//! Spec of the BackgroundLocation module: declarations only.

/// Follows the device while the app is closed or in the background, and tells
/// when it enters or leaves an area. Implemented in Swift with CoreLocation,
/// and in Kotlin with a foreground service and the geofences of Google Play
/// services. An app that needs the location only on its screen uses the Location
/// module, which asks for less.
#[crosstive::module(
    name = "BackgroundLocation",
    kind = "platform",
    platforms(android, ios)
)]
pub trait BackgroundLocation {
    /// Asks for the location all the time, and returns the answer. The user
    /// must have allowed the location while the app is in use before, or is
    /// asked for that first. Android 11 and later opens the settings.
    #[crosstive::requires(ios = "NSLocationWhenInUseUsageDescription")]
    #[crosstive::requires(ios = "NSLocationAlwaysAndWhenInUseUsageDescription")]
    #[crosstive::requires(android = "android.permission.ACCESS_COARSE_LOCATION")]
    #[crosstive::requires(android = "android.permission.ACCESS_FINE_LOCATION")]
    #[crosstive::requires(android = "android.permission.ACCESS_BACKGROUND_LOCATION")]
    async fn request_permission(&self) -> BackgroundLocationPermission;

    /// Returns the access without asking.
    async fn permission(&self) -> BackgroundLocationPermission;

    /// Follows the device until `stop`, also in the background, and reports it
    /// with `moved`. Call it while the app is on screen: `WhileInUse` is enough
    /// then. Calling it again changes the options.
    async fn start(&self, options: TrackingOptions) -> Result<(), BackgroundLocationError>;

    /// Ends `start`.
    async fn stop(&self);

    /// Whether `start` still follows the device.
    async fn is_tracking(&self) -> bool;

    /// The device moved. Listen in a file that `index.js` imports, not in a
    /// component: no screen exists in the background. A listener first gets the
    /// events from before it, up to the newest 64.
    #[crosstive::event]
    fn moved(&self) -> Vec<TrackedPosition>;

    /// Watches these areas in place of the ones before, also after the app was
    /// closed or the device restarted. An empty list ends it. Needs `Always`,
    /// and on Android the exact location.
    async fn set_areas(&self, areas: Vec<Area>) -> Result<(), BackgroundLocationError>;

    /// Returns the areas that are watched.
    async fn areas(&self) -> Vec<Area>;

    /// The device entered or left an area. Listen in a file that `index.js`
    /// imports.
    #[crosstive::event]
    fn crossed(&self) -> AreaCrossing;
}

/// When the app may read the location.
#[crosstive::enumeration]
pub enum BackgroundLocationPermission {
    /// Always, also when the app is closed.
    Always,
    /// While the app is on screen, and while `start` goes on.
    WhileInUse,
    /// Never.
    Denied,
    /// The user has not answered.
    NotAsked,
}

/// How to follow the device.
#[crosstive::record]
pub struct TrackingOptions {
    /// The notification that Android shows while it goes on.
    pub notification_android: TrackingNotification,
    /// How exact the positions are. `Balanced` unless set.
    pub accuracy: Option<TrackingAccuracy>,
    /// Meters the device moves before `moved` reports it again. `10` unless
    /// set.
    pub distance: Option<f64>,
}

/// What the user reads while Android tells the app where the device is.
#[crosstive::record]
pub struct TrackingNotification {
    /// The title.
    pub title: String,
    /// The text below it.
    pub text: Option<String>,
}

/// How exact a position must be. More exact takes more battery.
#[crosstive::enumeration]
pub enum TrackingAccuracy {
    /// About a kilometer.
    Low,
    /// About a hundred meters.
    Balanced,
    /// As exact as the device can.
    High,
}

/// Where the device was.
#[crosstive::record]
pub struct TrackedPosition {
    /// Degrees north of the equator.
    pub latitude: f64,
    /// Degrees east of Greenwich.
    pub longitude: f64,
    /// Radius in meters the device was probably within.
    pub accuracy: f64,
    /// Meters above sea level, when known.
    pub altitude: Option<f64>,
    /// Meters per second, when known.
    pub speed: Option<f64>,
    /// The direction of the movement, in degrees clockwise from north, when
    /// known.
    pub course: Option<f64>,
    /// When the device was there, in milliseconds since 1970.
    pub at: f64,
}

/// A circle on the map.
#[crosstive::record]
pub struct Area {
    /// Your name for it, which `crossed` returns: up to 100 characters. Each area
    /// has its own.
    pub id: String,
    /// Degrees north of the equator.
    pub latitude: f64,
    /// Degrees east of Greenwich.
    pub longitude: f64,
    /// Its radius in meters. Under `100` the system often misses it.
    pub radius: f64,
}

/// The device crossed the edge of an area.
#[crosstive::record]
pub struct AreaCrossing {
    /// The id of the area.
    pub id: String,
    /// `true` when it entered, `false` when it left.
    pub entered: bool,
    /// When, in milliseconds since 1970.
    pub at: f64,
}

/// Why a BackgroundLocation operation failed.
#[crosstive::error]
pub enum BackgroundLocationError {
    /// The user did not allow what the call needs.
    PermissionDenied,
    /// `start` was called while the app is not on screen.
    Busy,
    /// Location is turned off, or the device has no source for it.
    Unavailable,
    /// An area is not valid, or there are more than the system takes: 20 on
    /// iOS, 100 on Android.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
