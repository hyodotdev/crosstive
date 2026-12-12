//! Spec of the TrackingTransparency module: declarations only.

/// Apple's permission to track the user across other companies' apps.
/// Implemented in Swift; only iOS and tvOS have it.
#[crosstive::module(name = "TrackingTransparency", kind = "platform", platforms(ios, tvos))]
pub trait TrackingTransparency {
    /// The user's answer so far, without asking.
    fn status(&self) -> TrackingStatus;

    /// Asks the first time and returns the answer. Later calls return it
    /// without asking.
    #[crosstive::requires(ios = "NSUserTrackingUsageDescription")]
    async fn request(&self) -> TrackingStatus;
}

/// The user's answer about tracking.
#[crosstive::enumeration]
pub enum TrackingStatus {
    /// Not asked yet.
    Undetermined,
    /// The user allowed it.
    Granted,
    /// The user refused, or a device setting does.
    Denied,
}
