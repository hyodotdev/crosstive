//! Spec of the Location module: declarations only.

/// Where the device is, while the app is in use. Implemented in Swift and
/// Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "Location", kind = "platform")]
pub trait Location {
    /// Asks for the approximate location the first time and returns the
    /// user's answer. Later calls return it without asking.
    #[crosstive::requires(
        ios = "NSLocationWhenInUseUsageDescription",
        android = "android.permission.ACCESS_COARSE_LOCATION"
    )]
    async fn request_permission(&self) -> LocationAccess;

    /// Whether location is on in the device's settings. On the web, whether
    /// the page may ask for it.
    async fn services_enabled(&self) -> bool;

    /// Finds where the device is, to about a hundred meters when the device
    /// and the user allow it.
    async fn current(&self) -> Result<Position, LocationError>;

    /// Looks up the address at a position, in the user's language, or returns
    /// nothing when the system knows none. Needs a network connection.
    /// Browsers have no address lookup.
    #[crosstive::platforms(android, ios, tvos)]
    async fn address(
        &self,
        latitude: f64,
        longitude: f64,
    ) -> Result<Option<Address>, LocationError>;
}

/// Whether the app may read the location.
#[crosstive::enumeration]
pub enum LocationAccess {
    /// It may.
    Granted,
    /// It may not. The user said no, or closed the question.
    Denied,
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
    /// The device could not find its position, or location is off.
    Unavailable,
    /// The address lookup could not reach the network.
    Network,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
