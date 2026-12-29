//! Spec of the Location module: declarations only.

/// Reads where the device is while the app is in use, and turns positions
/// into addresses and back. Implemented in Swift and Kotlin, and in
/// TypeScript on the web with the Geolocation API.
#[crosstive::module(name = "Location", kind = "platform")]
pub trait Location {
    /// Asks the user for the location while the app is in use, once, and
    /// returns the answer. With `precise`, Android offers the exact position
    /// beside the approximate one; iOS and browsers always do.
    #[crosstive::requires(
        ios = "NSLocationWhenInUseUsageDescription",
        android = "android.permission.ACCESS_COARSE_LOCATION"
    )]
    #[crosstive::requires(android = "android.permission.ACCESS_FINE_LOCATION")]
    async fn request_permission(
        &self,
        options: Option<LocationPermissionOptions>,
    ) -> LocationPermission;

    /// Returns the access without asking.
    async fn permission(&self) -> LocationPermission;

    /// Whether the app gets the exact position rather than an area of a few
    /// kilometers. The user chooses, also later in the settings.
    async fn is_precise(&self) -> bool;

    /// Whether location is turned on for the device. Browsers answer whether
    /// the page may use it at all.
    async fn is_turned_on(&self) -> bool;

    /// Finds the device once, which can take half a minute indoors.
    async fn current(&self, options: Option<CurrentOptions>) -> Result<Position, LocationError>;

    /// Returns the last position the system found, at once, or `None`. In a
    /// browser, the last one that this page got.
    async fn last_known(&self) -> Result<Option<Position>, LocationError>;

    /// Follows the device until `unwatch`, and reports it with `moved`.
    /// Calling it again changes the options. It pauses while the app is in
    /// the background.
    #[crosstive::platforms(android, ios, web)]
    async fn watch(&self, options: Option<WatchOptions>) -> Result<(), LocationError>;

    /// Ends `watch`.
    #[crosstive::platforms(android, ios, web)]
    fn unwatch(&self);

    /// The device moved, while `watch` follows it.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn moved(&self) -> Position;

    /// `watch` cannot go on, for example because the user turned location off.
    #[crosstive::platforms(android, ios, web)]
    #[crosstive::event]
    fn lost(&self) -> LocationLoss;

    /// The device turned to another direction. Reported while someone
    /// listens.
    #[crosstive::platforms(android, ios)]
    #[crosstive::event]
    fn turned(&self) -> Heading;

    /// Looks up the address at a position, in the user's language, or returns
    /// nothing when the system knows none. Needs a network connection.
    /// Browsers have no address lookup.
    #[crosstive::platforms(android, ios, tvos)]
    async fn address(
        &self,
        latitude: f64,
        longitude: f64,
    ) -> Result<Option<Address>, LocationError>;

    /// Finds the positions of an address or a place name, the best match
    /// first. The list is empty when nothing matches.
    #[crosstive::platforms(android, ios, tvos)]
    async fn find(&self, address: String) -> Result<Vec<Coordinates>, LocationError>;
}

/// Whether the app may read the location.
#[crosstive::enumeration]
pub enum LocationPermission {
    /// It may.
    Granted,
    /// It may not. The user said no, or closed the question.
    Denied,
    /// The user has not answered. Only `permission` returns it.
    NotAsked,
}

/// A position on Earth.
#[crosstive::record]
pub struct Position {
    /// Degrees north of the equator.
    pub latitude: f64,
    /// Degrees east of Greenwich.
    pub longitude: f64,
    /// Radius in meters the device is probably within.
    pub accuracy: f64,
    /// Meters above sea level, when known.
    pub altitude: Option<f64>,
    /// Meters per second, when the device moves and the system knows it.
    pub speed: Option<f64>,
    /// The direction of the movement, in degrees clockwise from north, when
    /// known.
    pub course: Option<f64>,
    /// When the device was there, in milliseconds since 1970.
    pub at: f64,
}

/// The parts of an address the system knows.
#[crosstive::record]
pub struct Address {
    /// Two-letter country code.
    pub country_code: Option<String>,
    /// State or province.
    pub region: Option<String>,
    /// County, or the district of a large city.
    pub subregion: Option<String>,
    /// City or town.
    pub city: Option<String>,
    /// Neighborhood.
    pub district: Option<String>,
    /// Street name.
    pub street: Option<String>,
    /// Postal code.
    pub postal_code: Option<String>,
}

/// Why a Location operation failed.
#[crosstive::error]
pub enum LocationError {
    /// The user did not allow the location.
    PermissionDenied,
    /// The device could not find its position, location is off, or the device
    /// has no address lookup.
    Unavailable,
    /// The address lookup could not reach the network, or iOS needed it to
    /// find the position.
    Network,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}

/// What to ask the user for.
#[crosstive::record]
pub struct LocationPermissionOptions {
    /// Asks for the exact position. `false` unless set.
    pub precise: Option<bool>,
}

/// How exact a position must be. More exact takes longer and more battery.
#[crosstive::enumeration]
pub enum LocationAccuracy {
    /// About a kilometer.
    Low,
    /// About a hundred meters.
    Balanced,
    /// As exact as the device can.
    High,
}

/// How to find the device once.
#[crosstive::record]
pub struct CurrentOptions {
    /// `Balanced` unless set.
    pub accuracy: Option<LocationAccuracy>,
}

/// How to follow the device.
#[crosstive::record]
pub struct WatchOptions {
    /// `Balanced` unless set.
    pub accuracy: Option<LocationAccuracy>,
    /// Meters the device moves before `moved` reports it again. `0` unless
    /// set, which reports every change.
    pub distance: Option<f64>,
}

/// A point on the earth.
#[crosstive::record]
pub struct Coordinates {
    /// Degrees north of the equator.
    pub latitude: f64,
    /// Degrees east of Greenwich.
    pub longitude: f64,
}

/// Where the top of the device points.
#[crosstive::record]
pub struct Heading {
    /// Degrees clockwise from magnetic north.
    pub magnetic: f64,
    /// Degrees clockwise from the North Pole, or `None` while the position
    /// is not known.
    pub geographic: Option<f64>,
    /// How far off it can be, in degrees, or `None` when the system does not
    /// tell.
    pub accuracy: Option<f64>,
}

/// Why `watch` ended.
#[crosstive::record]
pub struct LocationLoss {
    /// What to do about it: ask for the permission, or for location to be
    /// turned on.
    pub reason: LocationLossReason,
    /// What the system reported.
    pub message: String,
}

/// What stopped `watch`.
#[crosstive::enumeration]
pub enum LocationLossReason {
    /// The user took the permission back.
    PermissionDenied,
    /// The user turned location off, or the device has no source for it.
    Unavailable,
}
