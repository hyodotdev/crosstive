//! Spec of the LocalDiscovery module: declarations only.

use std::collections::HashMap;

/// Finds printers, speakers, and other phones on the same network, and lets
/// them find this app, without typing an address. It speaks Bonjour, which is
/// also called mDNS or zero configuration. Implemented in Swift and Kotlin.
#[crosstive::module(
    name = "LocalDiscovery",
    kind = "platform",
    platforms(android, ios, tvos)
)]
pub trait LocalDiscovery {
    /// Looks for services of a type, such as `_ipp._tcp` for printers, until
    /// `stop_search`. `found` tells each one. Resolves once the search runs;
    /// iOS asks the user about the local network at the first search. A type
    /// that is searched already goes on.
    async fn start_search(&self, service_type: String) -> Result<(), LocalDiscoveryError>;

    /// Ends the search for a type. Does nothing when none runs.
    async fn stop_search(&self, service_type: String);

    /// Asks a service where it is now. Addresses change, so ask right before
    /// you connect. It tries for 10 seconds.
    async fn resolve(&self, service: Service) -> Result<ServiceAddress, LocalDiscoveryError>;

    /// Lets others find this app under a name, until `stop_announcing`, while
    /// the app is on the screen. Returns the service with the name it got: the
    /// system changes one that another device has already, to `Name (2)`. The
    /// same name, type, and port again replaces the one before.
    async fn announce(&self, options: Announcement) -> Result<Service, LocalDiscoveryError>;

    /// Nobody finds the service any more. Does nothing when it is not announced.
    async fn stop_announcing(&self, service: Service);

    /// A service of a searched type is there.
    #[crosstive::event]
    fn found(&self) -> Service;

    /// A service that was found is gone.
    #[crosstive::event]
    fn lost(&self) -> Service;
}

/// Something on the network that has a name.
#[crosstive::record]
pub struct Service {
    /// What its owner calls it, such as `Kitchen printer`.
    pub name: String,
    /// What it speaks, such as `_ipp._tcp`.
    pub service_type: String,
}

/// Where a service is.
#[crosstive::record]
pub struct ServiceAddress {
    /// Its IP address: IPv4 where it has one, otherwise IPv6.
    pub host: String,
    /// The port it listens on.
    pub port: u16,
    /// What else it tells about itself, by name. Values that are no text are
    /// left out.
    pub details: HashMap<String, String>,
}

/// What others find.
#[crosstive::record]
pub struct Announcement {
    /// What they see. The name of the device when left out, for which newer
    /// systems give only the model.
    pub name: Option<String>,
    /// What the app speaks, such as `_my-game._tcp`: an underscore, at most 15
    /// letters, digits, and hyphens, and `._tcp` or `._udp`.
    pub service_type: String,
    /// The port the app listens on, such as that of `Sockets.listen`.
    pub port: u16,
    /// More to tell, by name. Together at most a few hundred bytes.
    pub details: Option<HashMap<String, String>>,
}

/// Why a LocalDiscovery operation failed.
#[crosstive::error]
pub enum LocalDiscoveryError {
    /// This platform cannot look for services.
    Unavailable,
    /// The type is not one such as `_ipp._tcp`, the name is empty, the port is
    /// `0`, or a detail is too long or has `=` in its name.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The app may not do this: the user said no to the local network, or on
    /// iOS the type is missing from `NSBonjourServices`.
    PermissionDenied,
    /// The service does not answer.
    NotFound,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
